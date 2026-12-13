// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package main

// Registers the helper with Thunderbird: a native messaging host manifest that names
// this program and allows only this add-on to start it.

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
)

const (
	hostName = "ldap_people_photos"
	addonID  = "ldap-people-photos@thunderbird-ldap-photo"
)

type hostManifest struct {
	Name              string   `json:"name"`
	Description       string   `json:"description"`
	Path              string   `json:"path"`
	Type              string   `json:"type"`
	AllowedExtensions []string `json:"allowed_extensions"`
}

func manifestFor(program string) hostManifest {
	return hostManifest{
		Name:              hostName,
		Description:       "LDAP People with Photos helper: reads an LDAP directory for the Thunderbird add-on",
		Path:              program,
		Type:              "stdio",
		AllowedExtensions: []string{addonID},
	}
}

func writeManifest(path, program string) error {
	body, err := json.MarshalIndent(manifestFor(program), "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return os.WriteFile(path, append(body, '\n'), 0o644)
}

func thisProgram() (string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	return filepath.EvalSymlinks(exe)
}

func install(system bool) error {
	program, err := thisProgram()
	if err != nil {
		return err
	}
	if system {
		if err := checkSystemProgram(program); err != nil {
			return err
		}
	}
	where, err := registerHost(program, system)
	if err != nil {
		return err
	}
	fmt.Printf("Registered with Thunderbird: %s\nRestart Thunderbird if it is running.\n", where)
	return nil
}

func uninstall(system bool) error {
	where, removed, err := unregisterHost(system)
	if err != nil {
		return err
	}
	if !removed {
		fmt.Printf("Nothing was registered at %s.\n", where)
		return nil
	}
	fmt.Printf("Removed: %s\nStored passwords stay in the system keychain until you run forget-password.\n", where)
	return nil
}
