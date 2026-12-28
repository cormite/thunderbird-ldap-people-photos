// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package main

// Connections that fail part of the way. The add-on shows earlier results only for
// these ("unreachable"), and must never take a cut-off answer for a complete one: the
// automatic copy removes the people a complete answer does not name.

import (
	"bytes"
	"crypto/tls"
	"errors"
	"io"
	"net"
	"strings"
	"testing"
	"time"

	ber "github.com/go-asn1-ber/asn1-ber"
	ldap "github.com/go-ldap/ldap/v3"
	"github.com/zalando/go-keyring"
)

// scripted starts a directory on 127.0.0.1 that hands each connection to talk, and
// returns the address of its base DN.
func scripted(t *testing.T, talk func(net.Conn)) string {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func() { defer c.Close(); talk(c) }()
		}
	}()
	return "ldap://" + ln.Addr().String() + "/dc=x"
}

// sendPerson answers the search in request with one entry and no end of the search.
func sendPerson(c net.Conn, request *ber.Packet) {
	reply := ber.Encode(ber.ClassUniversal, ber.TypeConstructed, ber.TagSequence, nil, "")
	reply.AppendChild(ber.NewInteger(ber.ClassUniversal, ber.TypePrimitive, ber.TagInteger, request.Children[0].Value, ""))
	person := ber.Encode(ber.ClassApplication, ber.TypeConstructed, ldap.ApplicationSearchResultEntry, nil, "")
	person.AppendChild(ber.NewString(ber.ClassUniversal, ber.TypePrimitive, ber.TagOctetString, "cn=Anna,dc=x", ""))
	person.AppendChild(ber.Encode(ber.ClassUniversal, ber.TypeConstructed, ber.TagSequence, nil, ""))
	reply.AppendChild(person)
	c.Write(reply.Bytes())
}

func sendDone(c net.Conn, request *ber.Packet, code int64) {
	reply := ber.Encode(ber.ClassUniversal, ber.TypeConstructed, ber.TagSequence, nil, "")
	reply.AppendChild(ber.NewInteger(ber.ClassUniversal, ber.TypePrimitive, ber.TagInteger, request.Children[0].Value, ""))
	done := ber.Encode(ber.ClassApplication, ber.TypeConstructed, ldap.ApplicationSearchResultDone, nil, "")
	done.AppendChild(ber.NewInteger(ber.ClassUniversal, ber.TypePrimitive, ber.TagEnumerated, code, ""))
	done.AppendChild(ber.NewString(ber.ClassUniversal, ber.TypePrimitive, ber.TagOctetString, "", ""))
	done.AppendChild(ber.NewString(ber.ClassUniversal, ber.TypePrimitive, ber.TagOctetString, "", ""))
	reply.AppendChild(done)
	c.Write(reply.Bytes())
}

func shortSearch(t *testing.T) {
	searchTimeout, answerMargin = 100*time.Millisecond, 200*time.Millisecond
	t.Cleanup(func() { searchTimeout, answerMargin = 120*time.Second, 10*time.Second })
}

func wantError(t *testing.T, got map[string]any, sentence string) {
	t.Helper()
	message, _ := got["message"].(string)
	if got["type"] != "error" || got["code"] != nil || !strings.Contains(message, sentence) {
		t.Errorf("want an error without a code saying %q, got %v", sentence, got)
	}
}

func lastReply(t *testing.T, url string) map[string]any {
	t.Helper()
	var out bytes.Buffer
	req := map[string]any{"protocol": 1, "type": "search", "url": url, "filter": "(cn=*)", "attributes": []string{"cn"}, "limit": 10}
	if err := serve(frame(t, req), &out); err != nil {
		t.Fatal(err)
	}
	got := replies(t, &out)
	return got[len(got)-1]
}

func wantUnreachable(t *testing.T, got map[string]any, sentence string) {
	t.Helper()
	message, _ := got["message"].(string)
	if got["type"] != "error" || got["code"] != "unreachable" || !strings.Contains(message, sentence) {
		t.Errorf("want an unreachable error saying %q, got %v", sentence, got)
	}
}

func TestAConnectionThatDropsDuringTheSearchIsUnreachable(t *testing.T) {
	url := scripted(t, func(c net.Conn) {
		if p, err := ber.ReadPacket(c); err == nil {
			sendPerson(c, p)
		}
	})
	wantUnreachable(t, lastReply(t, url), "was lost")
}

func TestAnAnswerCutOffByTheTimeLimitIsNeverComplete(t *testing.T) {
	shortSearch(t)
	url := scripted(t, func(c net.Conn) {
		if p, err := ber.ReadPacket(c); err == nil {
			sendPerson(c, p)
		}
		io.Copy(io.Discard, c) // stays silent until the helper hangs up
	})
	for range 20 { // the library's own timer and ours race; neither may report "done"
		wantError(t, lastReply(t, url), "did not finish its answer")
	}
}

func TestADirectoryThatNeverStartsItsAnswerIsUnreachable(t *testing.T) {
	shortSearch(t)
	url := scripted(t, func(c net.Conn) { io.Copy(io.Discard, c) })
	for range 5 {
		wantUnreachable(t, lastReply(t, url), "was lost")
	}
}

// The directory's own "time limit exceeded" arrives just after its limit; the helper must
// still be listening then.
func TestTheDirectorysOwnTimeLimitIsItsAnswer(t *testing.T) {
	shortSearch(t)
	url := scripted(t, func(c net.Conn) {
		if p, err := ber.ReadPacket(c); err == nil {
			time.Sleep(searchTimeout + 2*time.Millisecond)
			sendDone(c, p, ldap.LDAPResultTimeLimitExceeded)
		}
	})
	for range 5 {
		wantError(t, lastReply(t, url), "result code 3")
	}
}

func TestACompleteAnswerStaysCompleteWhenTheServerHangsUpAfterIt(t *testing.T) {
	url := scripted(t, func(c net.Conn) {
		if p, err := ber.ReadPacket(c); err == nil {
			sendDone(c, p, ldap.LDAPResultSuccess)
		}
	})
	for range 100 {
		if got := lastReply(t, url); got["type"] != "done" {
			t.Fatalf("got %v", got)
		}
	}
}

func TestAnAnswerThatMakesNoSenseIsNotUnreachable(t *testing.T) {
	url := scripted(t, func(c net.Conn) {
		if p, err := ber.ReadPacket(c); err == nil {
			reply := ber.Encode(ber.ClassUniversal, ber.TypeConstructed, ber.TagSequence, nil, "")
			reply.AppendChild(ber.NewInteger(ber.ClassUniversal, ber.TypePrimitive, ber.TagInteger, p.Children[0].Value, ""))
			reply.AppendChild(ber.Encode(ber.ClassApplication, ber.TypeConstructed, ldap.ApplicationSearchResultDone, nil, ""))
			c.Write(reply.Bytes())
			io.Copy(io.Discard, c)
		}
	})
	wantError(t, lastReply(t, url), "could not be read")
}

// A server that refuses the encrypted connection is there: a changed TLS policy must be
// seen, not covered by earlier results.
func TestARefusedEncryptedConnectionIsNotUnreachable(t *testing.T) {
	for name, change := range map[string]func(*tls.Config){
		"only old TLS versions": func(c *tls.Config) { c.MinVersion, c.MaxVersion = tls.VersionTLS10, tls.VersionTLS11 },
		"no protocol in common": func(c *tls.Config) {
			c.MaxVersion, c.CipherSuites = tls.VersionTLS12, []uint16{tls.TLS_RSA_WITH_RC4_128_SHA}
		},
		"client certificate, with TLS 1.2": func(c *tls.Config) { c.ClientAuth, c.MaxVersion = tls.RequireAnyClientCert, tls.VersionTLS12 },
		"client certificate, with TLS 1.3": func(c *tls.Config) { c.ClientAuth, c.MinVersion = tls.RequireAnyClientCert, tls.VersionTLS13 },
	} {
		t.Run(name, func(t *testing.T) {
			port, pool := tlsFrontWith(t, "127.0.0.1:1", change)
			trustedRoots = pool
			defer func() { trustedRoots = nil }()
			wantError(t, lastReply(t, "ldaps://localhost:"+port+"/dc=x"), "encrypted connection")
		})
	}
}

// The refusal may also be read before the search is sent, when the library says nothing.
func TestARefusalReadBeforeTheSearchIsNotUnreachable(t *testing.T) {
	s, _ := parseServer("ldaps://dc.example.org/dc=x")
	w := &wire{}
	w.note(&net.OpError{Op: "remote error", Err: errors.New("tls: certificate required")}, 0)
	var gone unreachable
	if err := (&link{wire: w}).ended(s); errors.As(err, &gone) || !strings.Contains(err.Error(), "encrypted connection") {
		t.Errorf("got %v", err)
	}
}

func TestAnUnusableAnswerIsNotUnreachableWhenTheServerHangsUpAfterIt(t *testing.T) {
	url := scripted(t, func(c net.Conn) {
		if p, err := ber.ReadPacket(c); err == nil {
			sendDone(c, p, 4096)
		}
	})
	for range 100 {
		wantError(t, lastReply(t, url), "could not be read")
	}
}

func TestARequestThatCannotBeSentIsUnreachable(t *testing.T) {
	s, _ := parseServer("ldap://127.0.0.1:389/dc=x")
	w := &wire{}
	w.note(&net.OpError{Op: "write", Err: errors.New("network is unreachable")}, 1)
	var gone unreachable
	if err := (&link{wire: w}).explain(errors.New("unable to send request"), s); !errors.As(err, &gone) {
		t.Errorf("got %v", err)
	}
}

func TestASignInThatIsNeverAnsweredIsUnreachable(t *testing.T) {
	keyring.MockInit()
	bindTimeout = 200 * time.Millisecond
	t.Cleanup(func() { bindTimeout = 30 * time.Second })
	url := scripted(t, func(c net.Conn) { io.Copy(io.Discard, c) })
	s, _ := parseServer(url)
	passwords.set(s, "cn=reader", "test-only")
	var out bytes.Buffer
	serve(frame(t, map[string]any{"protocol": 1, "type": "search", "url": url, "bindDn": "cn=reader",
		"filter": "(cn=*)", "attributes": []string{"cn"}, "limit": 10}), &out)
	wantUnreachable(t, replies(t, &out)[0], "was lost")
}

func TestAServerThatIsNotThereIsUnreachable(t *testing.T) {
	wantUnreachable(t, lastReply(t, "ldap://127.0.0.1:1/dc=x"), "Cannot reach ldap://127.0.0.1:1; check the server address")
}

// What the directory, the certificate or the request is to blame for has no code: the
// add-on must show it, never an earlier result in its place.
func TestOtherFailuresAreNotUnreachable(t *testing.T) {
	refused := scripted(t, func(c net.Conn) {
		p, err := ber.ReadPacket(c)
		if err != nil {
			return
		}
		sendDone(c, p, ldap.LDAPResultInsufficientAccessRights)
	})
	port, _ := tlsFront(t, "127.0.0.1:1")
	for url, want := range map[string]string{
		refused:                               "result code 50",
		"ldaps://localhost:" + port + "/dc=x": "certificate was not accepted",
		"ldap://dc.example.org/dc=x":          "only allowed to this computer",
	} {
		got := lastReply(t, url)
		if message, _ := got["message"].(string); got["code"] != nil || !strings.Contains(message, want) {
			t.Errorf("%s: want %q without a code, got %v", url, want, got)
		}
	}
}
