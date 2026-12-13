// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

//go:build windows

package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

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

// unregisterHost reports whether a registration was there to remove.
func unregisterHost(system bool) (string, bool, error) {
	program, err := thisProgram()
	if err != nil {
		return "", false, err
	}
	path := filepath.Join(filepath.Dir(program), hostName+".json")
	keyErr := registry.DeleteKey(root(system), regPath)
	if keyErr != nil && !errors.Is(keyErr, registry.ErrNotExist) {
		return "", false, keyErr
	}
	fileErr := os.Remove(path)
	if fileErr != nil && !errors.Is(fileErr, os.ErrNotExist) {
		return "", false, fileErr
	}
	return path, keyErr == nil || fileErr == nil, nil
}

// checkSystemProgram refuses to register for every user a program outside Program
// Files, the folder only administrators can change by default; elsewhere one user
// could replace the helper and run code in every user's Thunderbird.
func checkSystemProgram(program string) error {
	for _, dir := range []string{os.Getenv("ProgramFiles"), os.Getenv("ProgramFiles(x86)")} {
		if dir != "" && strings.HasPrefix(strings.ToLower(program), strings.ToLower(dir)+`\`) {
			return nil
		}
	}
	return fmt.Errorf("install --system registers the helper for every user, so only administrators may be able to change it: copy it into %s first", os.Getenv("ProgramFiles"))
}
