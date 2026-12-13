// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package main

// Bind passwords live in the operating system's own store: the macOS Keychain, the
// Windows Credential Manager, or the Secret Service (GNOME Keyring, KWallet) on Linux.
// The helper never writes a password to a file, a log or a message.

import (
	"errors"
	"fmt"

	"github.com/zalando/go-keyring"
)

const keyringService = "LDAP People with Photos"

type passwordStore struct{}

var passwords passwordStore

func account(s server, bindDN string) string {
	return bindDN + " @ " + s.Address()
}

func (passwordStore) get(s server, bindDN string) (string, error) {
	password, err := keyring.Get(keyringService, account(s, bindDN))
	if errors.Is(err, keyring.ErrNotFound) {
		return "", fmt.Errorf("no password is stored for this bind DN on %s; run this once in a terminal: ldap-people-photos-helper set-password '%s' '%s'", s.Address(), s.Address(), bindDN)
	}
	if err != nil {
		return "", fmt.Errorf("the system keychain could not be read: %v", err)
	}
	return password, nil
}

func (passwordStore) set(s server, bindDN, password string) error {
	return keyring.Set(keyringService, account(s, bindDN), password)
}

// forget reports whether a password was stored.
func (passwordStore) forget(s server, bindDN string) (bool, error) {
	err := keyring.Delete(keyringService, account(s, bindDN))
	if errors.Is(err, keyring.ErrNotFound) {
		return false, nil
	}
	return err == nil, err
}
