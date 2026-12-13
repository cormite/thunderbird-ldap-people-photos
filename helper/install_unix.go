// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

//go:build !windows

package main

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
)

// Where Thunderbird looks for native messaging host manifests.
func manifestDir(system bool) (string, error) {
	if system {
		if runtime.GOOS == "darwin" {
			return "/Library/Application Support/Mozilla/NativeMessagingHosts", nil
		}
		return "/usr/lib/mozilla/native-messaging-hosts", nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	if runtime.GOOS == "darwin" {
		return filepath.Join(home, "Library", "Mozilla", "NativeMessagingHosts"), nil
	}
	return filepath.Join(home, ".mozilla", "native-messaging-hosts"), nil
}

func manifestPath(system bool) (string, error) {
	dir, err := manifestDir(system)
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, hostName+".json"), nil
}

func registerHost(program string, system bool) (string, error) {
	path, err := manifestPath(system)
	if err != nil {
		return "", err
	}
	return path, writeManifest(path, program)
}

// unregisterHost reports whether a manifest was there to remove.
func unregisterHost(system bool) (string, bool, error) {
	path, err := manifestPath(system)
	if err != nil {
		return "", false, err
	}
	err = os.Remove(path)
	if errors.Is(err, fs.ErrNotExist) {
		return path, false, nil
	}
	return path, err == nil, err
}

// checkSystemProgram refuses to register for every user a program that someone other
// than root could replace: the program and every folder above it must belong to root
// and be writable by nobody else, or one user could run code in every user's Thunderbird.
func checkSystemProgram(program string) error {
	for path := program; ; path = filepath.Dir(path) {
		info, err := os.Stat(path)
		if err != nil {
			return err
		}
		stat, ok := info.Sys().(*syscall.Stat_t)
		if !ok || stat.Uid != 0 || info.Mode().Perm()&0o022 != 0 {
			return fmt.Errorf("install --system registers the helper for every user, so only root can change it: %s must belong to root and be writable by nobody else; copy the helper with sudo into a folder of root's, such as /opt/ldap-people-photos, and run install --system from there", path)
		}
		if parent := filepath.Dir(path); parent == path {
			return nil
		}
	}
}
