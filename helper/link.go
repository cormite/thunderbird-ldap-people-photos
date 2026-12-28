// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package main

// The connection to the directory, and what its failures mean. go-ldap turns every
// input/output error into text or into one code of its own, so the connection itself
// remembers the first one that happened.

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"io"
	"net"
	"sync"
	"time"

	ldap "github.com/go-ldap/ldap/v3"
)

const connectTimeout = 15 * time.Second

// trustedRoots is nil in normal use: the operating system's trust store decides.
// Tests set it to a throwaway certificate authority.
var trustedRoots *x509.CertPool

// wire is a network connection that remembers its first error and counts its writes.
type wire struct {
	net.Conn
	mu     sync.Mutex
	failed error
	writes int
}

func (w *wire) note(err error, writes int) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.writes += writes
	if w.failed == nil {
		w.failed = err
	}
}

func (w *wire) Read(p []byte) (int, error) {
	n, err := w.Conn.Read(p)
	w.note(err, 0)
	return n, err
}

func (w *wire) Write(p []byte) (int, error) {
	n, err := w.Conn.Write(p)
	w.note(err, 1)
	return n, err
}

func (w *wire) state() (failed error, writes int) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.failed, w.writes
}

// link is an LDAP connection over a wire.
type link struct {
	*ldap.Conn
	wire *wire
}

func dial(s server) (*link, error) {
	ctx, cancel := context.WithTimeout(context.Background(), connectTimeout)
	defer cancel()
	conn, err := new(net.Dialer).DialContext(ctx, "tcp", net.JoinHostPort(s.Host, s.Port))
	if err != nil {
		return nil, err
	}
	if s.Scheme == "ldaps" {
		secure := tls.Client(conn, &tls.Config{ServerName: s.Host, MinVersion: tls.VersionTLS12, RootCAs: trustedRoots})
		if err := secure.HandshakeContext(ctx); err != nil {
			conn.Close()
			return nil, err
		}
		conn = secure
	}
	w := &wire{Conn: conn}
	l := &link{Conn: ldap.NewConn(w, s.Scheme == "ldaps"), wire: w}
	l.Start()
	return l, nil
}

// unreachable marks a failure of the connection itself, as opposed to an answer the
// directory gave or a secure connection it refused. The add-on is told so
// (errorReply.Code) and may then show the results of an earlier search.
type unreachable struct{ error }

// networkFailed says whether err is the network's doing. TLS alerts come as a
// *net.OpError too, named "remote error" or "local error": there the server answered.
func networkFailed(err error) bool {
	var op *net.OpError
	if errors.As(err, &op) {
		return op.Op != "remote error" && op.Op != "local error"
	}
	return errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, context.DeadlineExceeded)
}

func refusedSecurity(err error, s server) error {
	return fmt.Errorf("%s refused or could not set up the encrypted connection (%v); ask the directory administrator which TLS versions and certificates it accepts", s.Address(), err)
}

// explainDial turns a failure to connect into the sentence the add-on shows.
func explainDial(err error, s server) error {
	// With the system trust store, Go on macOS verifies through the platform and gets
	// plain errors rather than the x509 types; tls.CertificateVerificationError wraps
	// every verification failure on every platform.
	var verify *tls.CertificateVerificationError
	var tlsRecord tls.RecordHeaderError
	switch {
	case errors.As(err, &verify), errors.As(err, &tlsRecord):
		return fmt.Errorf("cannot reach %s: the server certificate was not accepted; use the host name the certificate names, and make sure this computer trusts the authority that issued it", s.Address())
	case networkFailed(err):
		return unreachable{fmt.Errorf("cannot reach %s; check the server address and port, and that this computer can reach the server", s.Address())}
	}
	return refusedSecurity(err, s)
}

func lost(s server) error {
	return unreachable{fmt.Errorf("the connection to %s was lost before the directory's answer was complete; try again", s.Address())}
}

// ended says why the connection gave no complete answer: it was lost, or the server
// refused the encrypted connection, which with TLS 1.3 shows only on the first read.
func (l *link) ended(s server) error {
	if failed, _ := l.wire.state(); failed != nil && !networkFailed(failed) {
		return refusedSecurity(failed, s)
	}
	return lost(s)
}

// explain turns an error on an open connection into the sentence the add-on shows.
func (l *link) explain(err error, s server) error {
	var le *ldap.Error
	if errors.As(err, &le) && le.ResultCode < ldap.ErrorNetwork {
		return explainResult(le, s)
	}
	// A Packet means that an answer came, even if the connection closed after it.
	answered := le != nil && le.Packet != nil
	if failed, _ := l.wire.state(); !answered && (failed != nil || timedOut(err)) {
		return l.ended(s)
	}
	return fmt.Errorf("the directory's answer could not be read (%v)", err)
}
