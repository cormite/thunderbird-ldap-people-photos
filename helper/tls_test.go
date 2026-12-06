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
	ln, err := tls.Listen("tcp", "127.0.0.1:0", &tls.Config{Certificates: []tls.Certificate{{Certificate: [][]byte{der}, PrivateKey: key}}})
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

// Over LDAPS: a certificate from an unknown issuer, a host name the certificate does not
// name, and finally a trusted certificate with the right name, anonymous and bound.
func TestLDAPS(t *testing.T) {
	raw := os.Getenv("LDAP_TEST_URL")
	if raw == "" {
		t.Skip("LDAP_TEST_URL not set")
	}
	u, _ := url.Parse(raw)
	port, pool := tlsFront(t, u.Host)
	keyring.MockInit()
	search := func(host, bindDN string) map[string]any {
		var out bytes.Buffer
		req := map[string]any{"protocol": 1, "type": "search", "url": "ldaps://" + host + ":" + port + u.Path + "??sub?",
			"bindDn": bindDN, "filter": "(objectClass=inetOrgPerson)", "attributes": []string{"cn", "jpegPhoto"}, "limit": 100}
		serve(frame(t, req), &out)
		got := replies(t, &out)
		return got[len(got)-1]
	}
	defer func() { trustedRoots = nil }()

	trustedRoots = nil // system trust store: the throwaway CA is unknown
	if got := search("localhost", ""); !strings.Contains(got["message"].(string), "certificate was not accepted") {
		t.Errorf("unknown issuer: %v", got)
	}
	trustedRoots = pool
	if got := search("127.0.0.1", ""); !strings.Contains(got["message"].(string), "certificate was not accepted") {
		t.Errorf("host name not in the certificate: %v", got)
	}
	if got := search("localhost", ""); got["type"] != "done" {
		t.Errorf("trusted, anonymous: %v", got)
	}
	dn, password := os.Getenv("LDAP_TEST_BIND_DN"), os.Getenv("LDAP_TEST_BIND_PASSWORD")
	if dn == "" {
		return
	}
	s, _ := parseServer("ldaps://localhost:" + port)
	passwords.set(s, dn, password)
	if got := search("localhost", dn); got["type"] != "done" {
		t.Errorf("trusted, bound: %v", got)
	}
}
