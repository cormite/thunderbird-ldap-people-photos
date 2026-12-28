// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package main

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"io"
	"math/big"
	"net"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/zalando/go-keyring"
)

// tlsFront starts an LDAPS listener on 127.0.0.1 with a certificate for "localhost",
// issued by a throwaway CA, that forwards each connection to the plain test directory.
// Returns the port and the CA pool.
func tlsFront(t *testing.T, backend string) (string, *x509.CertPool) {
	t.Helper()
	return tlsFrontWith(t, backend, func(*tls.Config) {})
}

// tlsFrontWith is tlsFront with a server whose TLS settings the test changes.
func tlsFrontWith(t *testing.T, backend string, change func(*tls.Config)) (string, *x509.CertPool) {
	t.Helper()
	caKey, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	caTmpl := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "Test Only CA"},
		NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour), IsCA: true,
		KeyUsage: x509.KeyUsageCertSign, BasicConstraintsValid: true}
	caDER, _ := x509.CreateCertificate(rand.Reader, caTmpl, caTmpl, &caKey.PublicKey, caKey)
	ca, _ := x509.ParseCertificate(caDER)
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	tmpl := &x509.Certificate{SerialNumber: big.NewInt(2), Subject: pkix.Name{CommonName: "localhost"},
		DNSNames: []string{"localhost"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour),
		KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	der, _ := x509.CreateCertificate(rand.Reader, tmpl, ca, &key.PublicKey, caKey)
	config := &tls.Config{Certificates: []tls.Certificate{{Certificate: [][]byte{der}, PrivateKey: key}}}
	change(config)
	ln, err := tls.Listen("tcp", "127.0.0.1:0", config)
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
			go func() {
				defer c.Close()
				// Finish the handshake first, so a client that rejects the certificate
				// sees that, whether or not a directory is behind the front.
				if err := c.(*tls.Conn).Handshake(); err != nil {
					return
				}
				b, err := net.Dial("tcp", backend)
				if err != nil {
					return
				}
				defer b.Close()
				go io.Copy(b, c)
				io.Copy(c, b)
			}()
		}
	}()
	pool := x509.NewCertPool()
	pool.AddCert(ca)
	_, port, _ := net.SplitHostPort(ln.Addr().String())
	return port, pool
}

// searchOver runs one search through serve() and returns the last reply.
func searchOver(t *testing.T, rawURL, bindDN string) map[string]any {
	t.Helper()
	var out bytes.Buffer
	req := map[string]any{"protocol": 1, "type": "search", "url": rawURL, "bindDn": bindDN,
		"filter": "(objectClass=inetOrgPerson)", "attributes": []string{"cn", "jpegPhoto"}, "limit": 100}
	serve(frame(t, req), &out)
	got := replies(t, &out)
	return got[len(got)-1]
}

// Certificates the helper must refuse: an issuer the system does not trust, and a host
// name the certificate does not name. Needs no directory, so it runs everywhere,
// including on each CI platform's own certificate verifier.
func TestLDAPSRejectsCertificates(t *testing.T) {
	port, pool := tlsFront(t, "127.0.0.1:1")
	defer func() { trustedRoots = nil }()
	rejected := func(host string) bool {
		got := searchOver(t, "ldaps://"+host+":"+port+"/dc=example,dc=org", "")
		msg, _ := got["message"].(string)
		return strings.Contains(msg, "certificate was not accepted")
	}
	trustedRoots = nil
	if !rejected("localhost") {
		t.Error("a certificate from an unknown issuer was not reported as such")
	}
	trustedRoots = pool
	if !rejected("127.0.0.1") {
		t.Error("a host name the certificate does not name was not reported as such")
	}
}

// Over LDAPS with a trusted certificate and the right name, anonymous and bound.
func TestLDAPS(t *testing.T) {
	raw := os.Getenv("LDAP_TEST_URL")
	if raw == "" {
		t.Skip("LDAP_TEST_URL not set")
	}
	u, _ := url.Parse(raw)
	port, pool := tlsFront(t, u.Host)
	keyring.MockInit()
	target := "ldaps://localhost:" + port + u.Path + "??sub?"
	trustedRoots = pool
	defer func() { trustedRoots = nil }()
	if got := searchOver(t, target, ""); got["type"] != "done" {
		t.Errorf("trusted, anonymous: %v", got)
	}
	dn, password := os.Getenv("LDAP_TEST_BIND_DN"), os.Getenv("LDAP_TEST_BIND_PASSWORD")
	if dn == "" {
		return
	}
	s, _ := parseServer("ldaps://localhost:" + port)
	passwords.set(s, dn, password)
	if got := searchOver(t, target, dn); got["type"] != "done" {
		t.Errorf("trusted, bound: %v", got)
	}
}
