// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package main

// One search on one fresh connection, the same work the add-on's Experiment does
// inside Thunderbird: bind, search, hand back every requested attribute as base64.

import (
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"time"

	ldap "github.com/go-ldap/ldap/v3"
)

const (
	searchTimeout = 120 * time.Second
	maxLimit      = 5000
	maxAttributes = 100
	maxFilter     = 4096
)

// trustedRoots is nil in normal use: the operating system's trust store decides.
// Tests set it to a throwaway certificate authority.
var trustedRoots *x509.CertPool

var dialer = func(s server) (*ldap.Conn, error) {
	addr := net.JoinHostPort(s.Host, s.Port)
	d := &net.Dialer{Timeout: 15 * time.Second}
	if s.Scheme == "ldaps" {
		config := &tls.Config{ServerName: s.Host, MinVersion: tls.VersionTLS12, RootCAs: trustedRoots}
		return ldap.DialURL("ldaps://"+addr, ldap.DialWithDialer(d), ldap.DialWithTLSConfig(config))
	}
	return ldap.DialURL("ldap://"+addr, ldap.DialWithDialer(d))
}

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
func bindFor(conn *ldap.Conn, s server, bindDN string) error {
	if bindDN == "" {
		return nil
	}
	password, err := passwords.get(s, bindDN)
	if err != nil {
		return err
	}
	if err := conn.Bind(bindDN, password); err != nil {
		return explain(err, s)
	}
	return nil
}

// explain turns connection and LDAP errors into the sentences the add-on shows.
func explain(err error, s server) error {
	// With the system trust store, Go on macOS verifies through the platform and gets
	// plain errors rather than the x509 types; tls.CertificateVerificationError wraps
	// every verification failure on every platform.
	var verify *tls.CertificateVerificationError
	var cert x509.UnknownAuthorityError
	var host x509.HostnameError
	var tlsRecord tls.RecordHeaderError
	var opErr *net.OpError
	switch {
	case ldap.IsErrorWithCode(err, ldap.LDAPResultInvalidCredentials):
		return errors.New("the directory refused the sign-in (bind); check the bind DN, or store the password again with set-password")
	case errors.As(err, &verify), errors.As(err, &cert), errors.As(err, &host), errors.As(err, &tlsRecord):
		return fmt.Errorf("cannot reach %s: the server certificate was not accepted; use the host name the certificate names, and make sure this computer trusts the authority that issued it", s.Address())
	case errors.As(err, &opErr):
		return fmt.Errorf("cannot reach %s; check the server address and port, and that this computer can reach the server", s.Address())
	}
	var le *ldap.Error
	if errors.As(err, &le) {
		return fmt.Errorf("the directory answered with LDAP result code %d", le.ResultCode)
	}
	return err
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

// search runs the request and streams entries to w in batches that Thunderbird accepts,
// then "done". It returns an error instead of writing one; serve() reports it.
func search(w io.Writer, req *request) error {
	if err := validate(req); err != nil {
		return err
	}
	s, err := parseServer(req.URL)
	if err != nil {
		return err
	}
	conn, err := dialer(s)
	if err != nil {
		return explain(err, s)
	}
	defer conn.Close()
	conn.SetTimeout(searchTimeout)
	if err := bindFor(conn, s, req.BindDN); err != nil {
		return err
	}
	result, err := conn.Search(ldap.NewSearchRequest(s.BaseDN, s.Scope, ldap.NeverDerefAliases,
		req.Limit, int(searchTimeout.Seconds()), false, req.Filter, req.Attributes, nil))
	truncated := ldap.IsErrorWithCode(err, ldap.LDAPResultSizeLimitExceeded)
	if err != nil && !truncated {
		return explain(err, s)
	}
	if result != nil {
		if err := streamEntries(w, result.Entries); err != nil {
			return err
		}
	}
	return writeMessage(w, doneReply{Type: "done", Truncated: truncated})
}

func streamEntries(w io.Writer, entries []*ldap.Entry) error {
	batch, size := []entry{}, 0
	flush := func() error {
		if len(batch) == 0 {
			return nil
		}
		err := writeMessage(w, entriesReply{Type: "entries", Entries: batch})
		batch, size = []entry{}, 0
		return err
	}
	for _, e := range entries {
		enc := encode(e)
		raw, _ := json.Marshal(enc)
		if len(raw) > maxOutgoing-64 {
			return fmt.Errorf("one person's entry is larger than Thunderbird accepts (%d bytes); request fewer or smaller attributes", len(raw))
		}
		if size+len(raw) > batchBytes {
			if err := flush(); err != nil {
				return err
			}
		}
		batch = append(batch, enc)
		size += len(raw) + 1
	}
	return flush()
}
