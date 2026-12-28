// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package main

// One search on one fresh connection, the same work the add-on's Experiment does
// inside Thunderbird: bind, search, hand back every requested attribute as base64.

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"regexp"
	"time"

	ldap "github.com/go-ldap/ldap/v3"
)

const (
	maxLimit      = 5000
	maxAttributes = 100
	maxFilter     = 4096
)

// How long the sign-in and one search may take. Tests shorten them.
var (
	bindTimeout   = 30 * time.Second
	searchTimeout = 120 * time.Second
	// The server is told searchTimeout; its own "time limit exceeded" may take a moment.
	answerMargin = 10 * time.Second
)

func validate(req *request) error {
	switch {
	case req.Protocol != protocolVersion:
		return fmt.Errorf("the add-on speaks protocol %d, this helper speaks %d; update the one that is older", req.Protocol, protocolVersion)
	case req.Limit < 1 || req.Limit > maxLimit:
		return fmt.Errorf("limit must be between 1 and %d", maxLimit)
	case len(req.Attributes) == 0 || len(req.Attributes) > maxAttributes:
		return fmt.Errorf("between 1 and %d attributes must be requested", maxAttributes)
	case req.Filter == "" || len(req.Filter) > maxFilter:
		return fmt.Errorf("the search filter is empty or too long")
	}
	return nil
}

// bindFor signs in: anonymously without a bind DN, otherwise with the password the
// user stored in the system keychain (see set-password). The password never leaves
// this process.
func bindFor(conn *link, s server, bindDN string) error {
	if bindDN == "" {
		return nil
	}
	password, err := passwords.get(s, bindDN)
	if err != nil {
		return err
	}
	if err := conn.Bind(bindDN, password); err != nil {
		return conn.explain(err, s)
	}
	return nil
}

// explainResult turns the directory's own refusal into the sentence the add-on shows.
func explainResult(err *ldap.Error, s server) error {
	if err.ResultCode != ldap.LDAPResultInvalidCredentials {
		return fmt.Errorf("the directory answered with LDAP result code %d", err.ResultCode)
	}
	if why, ok := activeDirectoryReasons[adReason(err)]; ok {
		return fmt.Errorf("the directory refused the sign-in (bind): %s", why)
	}
	return errors.New("the directory refused the sign-in (bind); check the bind DN, or store the password again with set-password")
}

// timedOut recognises the library's own time limit: its network code, with no answer attached.
func timedOut(err error) bool {
	var le *ldap.Error
	return errors.As(err, &le) && le.ResultCode == ldap.ErrorNetwork && le.Packet == nil
}

// Active Directory says why a bind failed in the diagnostic text, "data 52e" for
// example (Microsoft, "LDAP bind error codes" in the AD DS documentation). Telling a
// locked account from a wrong password keeps people from trying again and again.
var activeDirectoryReasons = map[string]string{
	"525": "the bind DN names no account; check it",
	"52e": "the password is wrong; store it again with set-password",
	"530": "this account may not sign in at this time",
	"531": "this account may not sign in from this computer",
	"532": "the password has expired; change it, then store it again with set-password",
	"533": "the account is disabled",
	"701": "the account has expired",
	"773": "the user must change the password before signing in; change it, then store it again with set-password",
	"775": "the account is locked; wait or ask the directory administrator, and do not try again until then",
}

var adData = regexp.MustCompile(`\bdata ([0-9a-f]{3}),`)

func adReason(err error) string {
	if m := adData.FindStringSubmatch(err.Error()); m != nil {
		return m[1]
	}
	return ""
}

func encode(e *ldap.Entry) entry {
	out := entry{}
	for _, a := range e.Attributes {
		values := make([]string, len(a.ByteValues))
		for i, v := range a.ByteValues {
			values[i] = base64.StdEncoding.EncodeToString(v)
		}
		out[a.Name] = values
	}
	return out
}

// search runs the request and streams entries to w, as the directory sends them, in
// batches that Thunderbird accepts, then "done". It returns an error instead of writing
// one; serve() reports it.
func search(w io.Writer, req *request) error {
	if err := validate(req); err != nil {
		return err
	}
	s, err := parseServer(req.URL)
	if err != nil {
		return err
	}
	conn, err := dial(s)
	if err != nil {
		return explainDial(err, s)
	}
	defer conn.Close()
	conn.SetTimeout(bindTimeout)
	if err := bindFor(conn, s, req.BindDN); err != nil {
		return err
	}
	conn.SetTimeout(searchTimeout + answerMargin)
	ctx, cancel := context.WithTimeout(context.Background(), searchTimeout+answerMargin)
	defer cancel()
	_, writesBefore := conn.wire.state()
	response := conn.SearchAsync(ctx, ldap.NewSearchRequest(s.BaseDN, s.Scope, ldap.NeverDerefAliases,
		req.Limit, int(searchTimeout.Seconds()), false, req.Filter, req.Attributes, nil), 64)
	out := &batcher{w: w}
	received := 0
	for response.Next() {
		// Continuation references (Active Directory's DNS zone partitions, for example)
		// come without an entry; they are other naming contexts, not people left out.
		if e := response.Entry(); e != nil {
			received++
			if err := out.add(e); err != nil {
				return err
			}
		}
	}
	truncated := ldap.IsErrorWithCode(response.Err(), ldap.LDAPResultSizeLimitExceeded)
	failed, writes := conn.wire.state()
	switch {
	case truncated:
	// People arrived and then time ran out: the directory is there, but slow. The library
	// may end the stream without an error here, so this must never pass for a complete answer.
	case received > 0 && failed == nil && (ctx.Err() != nil || timedOut(response.Err())):
		return fmt.Errorf("the directory did not finish its answer in %d seconds; try again, or narrow the scope filter", int((searchTimeout + answerMargin).Seconds()))
	case response.Err() != nil:
		return conn.explain(response.Err(), s)
	// The library also says nothing when the connection closed before the request was sent.
	case ctx.Err() != nil, writes == writesBefore:
		return conn.ended(s)
	}
	if err := out.flush(); err != nil {
		return err
	}
	return writeMessage(w, doneReply{Type: "done", Truncated: truncated})
}

// batcher collects entries into messages no larger than Thunderbird accepts.
type batcher struct {
	w     io.Writer
	batch []entry
	size  int
}

func (b *batcher) add(e *ldap.Entry) error {
	enc, size, err := fitting(e)
	if err != nil {
		return err
	}
	if b.size+size > batchBytes {
		if err := b.flush(); err != nil {
			return err
		}
	}
	b.batch = append(b.batch, enc)
	b.size += size + 1
	return nil
}

func (b *batcher) flush() error {
	if len(b.batch) == 0 {
		return nil
	}
	err := writeMessage(b.w, entriesReply{Type: "entries", Entries: b.batch})
	b.batch, b.size = nil, 0
	return err
}

// fitting encodes an entry and, while it is too large for one message, leaves out its
// largest attribute (in practice an oversized picture), saying so on standard error,
// which Thunderbird shows in its error console. The add-on then reports no picture.
func fitting(e *ldap.Entry) (entry, int, error) {
	enc := encode(e)
	for {
		raw, err := json.Marshal(enc)
		if err != nil {
			return nil, 0, err
		}
		if len(raw) <= maxOutgoing-64 {
			return enc, len(raw), nil
		}
		name := largest(enc)
		if name == "" {
			return nil, 0, fmt.Errorf("one person's entry is larger than Thunderbird accepts (%d bytes)", len(raw))
		}
		fmt.Fprintf(os.Stderr, "ldap-people-photos-helper: left out %s of one entry: the entry is larger than Thunderbird accepts\n", name)
		delete(enc, name)
	}
}

func largest(enc entry) string {
	name, most := "", 0
	for attribute, values := range enc {
		size := 0
		for _, v := range values {
			size += len(v)
		}
		if size > most {
			name, most = attribute, size
		}
	}
	return name
}
