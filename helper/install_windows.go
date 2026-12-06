// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

//go:build windows

package main

import (
	"errors"
	"os"
	"path/filepath"

	"golang.org/x/sys/windows/registry"
)

// On Windows Thunderbird finds the manifest through the registry:
// HKCU (or HKLM) \Software\Mozilla\NativeMessagingHosts\<name>, default value = manifest path.
const regPath = `Software\Mozilla\NativeMessagingHosts\` + hostName

func root(system bool) registry.Key {
	if system {
		return registry.LOCAL_MACHINE
	}
	return registry.CURRENT_USER
}

func registerHost(program string, system bool) (string, error) {
	path := filepath.Join(filepath.Dir(program), hostName+".json")
	if err := writeManifest(path, program); err != nil {
		return "", err
	}
	key, _, err := registry.CreateKey(root(system), regPath, registry.SET_VALUE)
	if err != nil {
		return "", err
	}
	defer key.Close()
	if err := key.SetStringValue("", path); err != nil {
		return "", err
	}
	return path, nil
}

func unregisterHost(system bool) (string, error) {
	program, err := thisProgram()
	if err != nil {
		return "", err
	}
	path := filepath.Join(filepath.Dir(program), hostName+".json")
	if err := registry.DeleteKey(root(system), regPath); err != nil && !errors.Is(err, registry.ErrNotExist) {
		return "", err
	}
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return "", err
	}
	return path, nil
}
