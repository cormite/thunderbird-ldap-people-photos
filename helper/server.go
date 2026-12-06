// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package main

// Reading the LDAP URL the add-on sends, with the same rules the add-on applies:
// ldaps:// everywhere, plain ldap:// only to this computer.

import (
	"fmt"
	"net"
	"net/url"
	"strings"

	ldap "github.com/go-ldap/ldap/v3"
)

type server struct {
	Scheme string // "ldaps" or "ldap"
	Host   string // host name as typed, for TLS verification
	Port   string
	BaseDN string
	Scope  int
}

// Address is how the server is named in the keychain and in messages: scheme://host:port.
func (s server) Address() string {
	return s.Scheme + "://" + net.JoinHostPort(s.Host, s.Port)
}

var scopes = map[string]int{
	"":     ldap.ScopeWholeSubtree,
	"sub":  ldap.ScopeWholeSubtree,
	"one":  ldap.ScopeSingleLevel,
	"base": ldap.ScopeBaseObject,
}

func isLocal(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// parseServer reads ldaps://host:port/BASE??scope?filter (RFC 4516). The filter in the
// URL is ignored: the request carries its own.
func parseServer(raw string) (server, error) {
	u, err := url.Parse(raw)
	if err != nil {
		return server{}, fmt.Errorf("the server address is not a valid LDAP URL")
	}
	s := server{Scheme: strings.ToLower(u.Scheme), Host: u.Hostname(), Port: u.Port()}
	if s.Host == "" {
		return server{}, fmt.Errorf("the server address has no host name")
	}
	switch s.Scheme {
	case "ldaps":
		if s.Port == "" {
			s.Port = "636"
		}
	case "ldap":
		if !isLocal(s.Host) {
			return server{}, fmt.Errorf("plain ldap:// is only allowed to this computer; use ldaps://")
		}
		if s.Port == "" {
			s.Port = "389"
		}
	default:
		return server{}, fmt.Errorf("the server address must start with ldaps://")
	}
	base, err := url.PathUnescape(strings.TrimPrefix(u.EscapedPath(), "/"))
	if err != nil {
		return server{}, fmt.Errorf("the base DN in the server address is not valid")
	}
	s.BaseDN = base
	parts := strings.Split(u.RawQuery, "?") // attributes ? scope ? filter
	scope := ""
	if len(parts) > 1 {
		scope = strings.ToLower(parts[1])
	}
	value, ok := scopes[scope]
	if !ok {
		return server{}, fmt.Errorf("unknown search scope %q", scope)
	}
	s.Scope = value
	return s, nil
}
