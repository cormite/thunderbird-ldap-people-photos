// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

//go:build !windows

package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/zalando/go-keyring"
)

func TestSystemInstallNeedsAProgramOnlyRootCanChange(t *testing.T) {
	program := filepath.Join(t.TempDir(), "helper")
	os.WriteFile(program, []byte("#!/bin/sh\n"), 0o755)
	if err := checkSystemProgram(program); err == nil || !strings.Contains(err.Error(), "only root can change") {
		t.Errorf("a helper in a user's folder: %v", err)
	}
	if err := checkSystemProgram("/bin/ls"); err != nil {
		t.Errorf("a program in /bin: %v", err)
	}
}

func TestCommands(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	keyring.MockInit()
	if err := run([]string{"install"}); err != nil {
		t.Fatal(err)
	}
	path, _ := manifestPath(false)
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("install wrote no manifest: %v", err)
	}
	if err := run([]string{"uninstall"}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Error("uninstall left the manifest")
	}
	if err := run([]string{"uninstall"}); err != nil {
		t.Errorf("uninstalling twice: %v", err)
	}
	if err := run([]string{"version"}); err != nil {
		t.Error(err)
	}
	if err := run([]string{"frobnicate"}); err == nil {
		t.Error("an unknown command must fail")
	}
	if err := run([]string{"set-password", "ldaps://h"}); err == nil {
		t.Error("set-password without a bind DN must fail")
	}
	if err := run([]string{"forget-password", "ldaps://h:636", "cn=x"}); err != nil {
		t.Error(err)
	}
	if err := run([]string{"forget-password", "http://h", "cn=x"}); err == nil {
		t.Error("forget-password must check the address")
	}
	if dir, _ := manifestDir(true); !strings.Contains(dir, "ozilla") {
		t.Errorf("system manifest folder: %s", dir)
	}
	if capitalise("") != "" {
		t.Error("capitalise of nothing")
	}
}

func TestUninstallSaysWhetherAnythingWasRegistered(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	if _, err := registerHost("/opt/helper", false); err != nil {
		t.Fatal(err)
	}
	if _, removed, err := unregisterHost(false); !removed || err != nil {
		t.Errorf("first uninstall: %v %v", removed, err)
	}
	if _, removed, err := unregisterHost(false); removed || err != nil {
		t.Errorf("second uninstall: %v %v", removed, err)
	}
}
