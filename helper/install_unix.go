// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

//go:build !windows

package main

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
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

func unregisterHost(system bool) (string, error) {
	path, err := manifestPath(system)
	if err != nil {
		return "", err
	}
	if err := os.Remove(path); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return "", err
	}
	return path, nil
}
