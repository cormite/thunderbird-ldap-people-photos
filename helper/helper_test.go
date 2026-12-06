// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package main

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	ldap "github.com/go-ldap/ldap/v3"
	"github.com/zalando/go-keyring"
)

// frame packs requests the way Thunderbird sends them.
func frame(t *testing.T, msgs ...any) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	for _, m := range msgs {
		body, err := json.Marshal(m)
		if err != nil {
			t.Fatal(err)
		}
		binary.Write(&buf, binary.LittleEndian, uint32(len(body)))
		buf.Write(body)
	}
	return &buf
}

// replies unpacks everything the helper wrote.
func replies(t *testing.T, out *bytes.Buffer) []map[string]any {
	t.Helper()
	var all []map[string]any
	for out.Len() > 0 {
		var size uint32
		binary.Read(out, binary.LittleEndian, &size)
		if size > maxOutgoing {
			t.Fatalf("reply of %d bytes exceeds Thunderbird's limit", size)
		}
		var m map[string]any
		if err := json.Unmarshal(out.Next(int(size)), &m); err != nil {
			t.Fatal(err)
		}
		all = append(all, m)
	}
	return all
}

func TestHelloAndUnknown(t *testing.T) {
	var out bytes.Buffer
	if err := serve(frame(t, map[string]any{"type": "hello", "protocol": 1}, map[string]any{"type": "dance"}), &out); err != nil {
		t.Fatal(err)
	}
	got := replies(t, &out)
	if got[0]["type"] != "hello" || got[0]["protocol"] != float64(1) || got[0]["version"] != version {
		t.Errorf("hello: %v", got[0])
	}
	if got[1]["type"] != "error" || !strings.Contains(got[1]["message"].(string), `"dance"`) {
		t.Errorf("unknown: %v", got[1])
	}
}

func TestBrokenInput(t *testing.T) {
	var out bytes.Buffer
	big := new(bytes.Buffer)
	binary.Write(big, binary.LittleEndian, uint32(maxIncoming+1))
	if err := serve(big, &out); err == nil || replies(t, &out)[0]["type"] != "error" {
		t.Error("an oversized request must be refused")
	}
	notJSON := new(bytes.Buffer)
	binary.Write(notJSON, binary.LittleEndian, uint32(3))
	notJSON.WriteString("{x}")
	out.Reset()
	if err := serve(notJSON, &out); err == nil || !strings.Contains(replies(t, &out)[0]["message"].(string), "not valid JSON") {
		t.Error("broken JSON must be refused")
	}
	short := new(bytes.Buffer)
	binary.Write(short, binary.LittleEndian, uint32(10))
	short.WriteString("{}")
	if _, err := readMessage(short); !errors.Is(err, io.ErrUnexpectedEOF) {
		t.Errorf("a cut-off request: %v", err)
	}
}

func TestParseServer(t *testing.T) {
	cases := []struct {
		in, addr, base string
		scope          int
		err            string
	}{
		{"ldaps://dc01.example.org:636/DC=example,DC=org??sub?(objectclass=*)", "ldaps://dc01.example.org:636", "DC=example,DC=org", ldap.ScopeWholeSubtree, ""},
		{"ldaps://dc01.example.org/OU=M%C3%BCnchen,DC=example,DC=org??one?", "ldaps://dc01.example.org:636", "OU=München,DC=example,DC=org", ldap.ScopeSingleLevel, ""},
		{"ldap://127.0.0.1:3389/dc=example,dc=org??base", "ldap://127.0.0.1:3389", "dc=example,dc=org", ldap.ScopeBaseObject, ""},
		{"ldap://localhost/dc=x", "ldap://localhost:389", "dc=x", ldap.ScopeWholeSubtree, ""},
		{"ldap://[::1]:389/dc=x", "ldap://[::1]:389", "dc=x", ldap.ScopeWholeSubtree, ""},
		{"ldap://dc01.example.org/dc=x", "", "", 0, "only allowed to this computer"},
		{"https://dc01.example.org/dc=x", "", "", 0, "must start with ldaps://"},
		{"ldaps:///dc=x", "", "", 0, "no host name"},
		{"ldaps://h/dc=x??deep?", "", "", 0, "unknown search scope"},
		{"ldaps://h/%zz", "", "", 0, "not a valid LDAP URL"},
	}
	for _, c := range cases {
		s, err := parseServer(c.in)
		if c.err != "" {
			if err == nil || !strings.Contains(err.Error(), c.err) {
				t.Errorf("%s: want error %q, got %v", c.in, c.err, err)
			}
			continue
		}
		if err != nil || s.Address() != c.addr || s.BaseDN != c.base || s.Scope != c.scope {
			t.Errorf("%s: got %+v %v", c.in, s, err)
		}
	}
}

func TestValidate(t *testing.T) {
	ok := request{Protocol: 1, Type: "search", Filter: "(cn=*)", Attributes: []string{"cn"}, Limit: 1}
	if err := validate(&ok); err != nil {
		t.Fatal(err)
	}
	bad := map[string]func(r *request){
		"protocol":   func(r *request) { r.Protocol = 2 },
		"limit":      func(r *request) { r.Limit = maxLimit + 1 },
		"attributes": func(r *request) { r.Attributes = nil },
		"filter":     func(r *request) { r.Filter = "" },
	}
	for what, change := range bad {
		r := ok
		change(&r)
		if err := validate(&r); err == nil || !strings.Contains(err.Error(), what) {
			t.Errorf("%s: %v", what, err)
		}
	}
}

func TestBatchesStayUnderThunderbirdsLimit(t *testing.T) {
	photo := bytes.Repeat([]byte{0xff}, 100<<10) // a large thumbnailPhoto
	var entries []*ldap.Entry
	for i := 0; i < 30; i++ {
		entries = append(entries, ldap.NewEntry("cn=x", map[string][]string{"cn": {"Person"}, "jpegPhoto": {string(photo)}}))
	}
	var out bytes.Buffer
	if err := streamEntries(&out, entries); err != nil {
		t.Fatal(err)
	}
	got, n := replies(t, &out), 0
	for _, m := range got {
		n += len(m["entries"].([]any))
	}
	if n != 30 || len(got) < 2 {
		t.Errorf("%d entries in %d messages", n, len(got))
	}
	huge := ldap.NewEntry("cn=x", map[string][]string{"jpegPhoto": {string(bytes.Repeat([]byte{1}, maxOutgoing))}})
	if err := streamEntries(&out, []*ldap.Entry{huge}); err == nil || !strings.Contains(err.Error(), "larger than Thunderbird accepts") {
		t.Errorf("an entry too large to send: %v", err)
	}
	if err := writeMessage(&out, strings.Repeat("x", maxOutgoing)); !errors.Is(err, errTooLarge) {
		t.Errorf("writeMessage must refuse what Thunderbird refuses: %v", err)
	}
}

func TestExplain(t *testing.T) {
	s, _ := parseServer("ldaps://dc01.example.org:636/dc=x")
	cases := map[string]error{
		"refused the sign-in": ldap.NewError(ldap.LDAPResultInvalidCredentials, errors.New("49")),
		"LDAP result code 32": ldap.NewError(ldap.LDAPResultNoSuchObject, errors.New("32")),
		"something else":      errors.New("something else"),
	}
	for want, err := range cases {
		if got := explain(err, s).Error(); !strings.Contains(got, want) {
			t.Errorf("%v → %q", err, got)
		}
	}
}

func TestManifest(t *testing.T) {
	path := filepath.Join(t.TempDir(), "hosts", hostName+".json")
	if err := writeManifest(path, "/opt/helper"); err != nil {
		t.Fatal(err)
	}
	var m hostManifest
	raw, _ := os.ReadFile(path)
	json.Unmarshal(raw, &m)
	if m.Name != hostName || m.Path != "/opt/helper" || m.Type != "stdio" || len(m.AllowedExtensions) != 1 || m.AllowedExtensions[0] != addonID {
		t.Errorf("manifest: %+v", m)
	}
}

func TestPasswordStore(t *testing.T) {
	keyring.MockInit()
	s, _ := parseServer("ldaps://dc01.example.org:636/dc=x")
	if _, err := passwords.get(s, "cn=reader"); err == nil || !strings.Contains(err.Error(), "set-password 'ldaps://dc01.example.org:636' 'cn=reader'") {
		t.Errorf("missing password must name the command: %v", err)
	}
	passwords.set(s, "cn=reader", "test-only")
	if p, _ := passwords.get(s, "cn=reader"); p != "test-only" {
		t.Error("stored password not read back")
	}
	passwords.forget(s, "cn=reader")
	if err := passwords.forget(s, "cn=reader"); err != nil {
		t.Errorf("forgetting twice: %v", err)
	}
}

// Against a real test directory: LDAP_TEST_URL=ldap://127.0.0.1:3389/dc=example,dc=org
// LDAP_TEST_BIND_DN and LDAP_TEST_BIND_PASSWORD (test fixture values) enable the bind cases.
func TestAgainstDirectory(t *testing.T) {
	url := os.Getenv("LDAP_TEST_URL")
	if url == "" {
		t.Skip("LDAP_TEST_URL not set")
	}
	keyring.MockInit()
	run := func(bindDN string, filter string, limit int) []map[string]any {
		var out bytes.Buffer
		req := map[string]any{"protocol": 1, "type": "search", "url": url + "??sub?(objectclass=*)", "bindDn": bindDN,
			"filter": filter, "attributes": []string{"cn", "mail", "jpegPhoto", "entryDN"}, "limit": limit}
		if err := serve(frame(t, req), &out); err != nil {
			t.Fatal(err)
		}
		return replies(t, &out)
	}
	got := run("", "(objectClass=inetOrgPerson)", 100)
	last := got[len(got)-1]
	if last["type"] != "done" || last["truncated"] != false {
		t.Fatalf("anonymous search: %v", last)
	}
	people, photos := 0, 0
	for _, m := range got[:len(got)-1] {
		for _, e := range m["entries"].([]any) {
			people++
			if p, ok := e.(map[string]any)["jpegPhoto"]; ok {
				raw, _ := base64.StdEncoding.DecodeString(p.([]any)[0].(string))
				if len(raw) > 2 && raw[0] == 0xff && raw[1] == 0xd8 || len(raw) > 4 && string(raw[1:4]) == "PNG" {
					photos++
				}
			}
		}
	}
	if people == 0 || photos == 0 {
		t.Errorf("found %d people, %d photos", people, photos)
	}
	if got := run("", "(objectClass=inetOrgPerson)", 1); got[len(got)-1]["truncated"] != true {
		t.Errorf("limit 1 must report truncated: %v", got[len(got)-1])
	}
	if got := run("cn=nobody,dc=example,dc=org", "(cn=*)", 1); !strings.Contains(got[0]["message"].(string), "No password is stored") {
		t.Errorf("bind without stored password: %v", got[0])
	}
	dn, password := os.Getenv("LDAP_TEST_BIND_DN"), os.Getenv("LDAP_TEST_BIND_PASSWORD")
	if dn == "" {
		return
	}
	s, _ := parseServer(url)
	passwords.set(s, dn, "wrong-"+password)
	if got := run(dn, "(cn=*)", 1); !strings.Contains(got[0]["message"].(string), "refused the sign-in") {
		t.Errorf("wrong password: %v", got[0])
	}
	passwords.set(s, dn, password)
	if got := run(dn, "(objectClass=inetOrgPerson)", 100); got[len(got)-1]["type"] != "done" {
		t.Errorf("correct password: %v", got[len(got)-1])
	}
}

func TestUnreachable(t *testing.T) {
	var out bytes.Buffer
	req := map[string]any{"protocol": 1, "type": "search", "url": "ldap://127.0.0.1:1/dc=x", "filter": "(cn=*)", "attributes": []string{"cn"}, "limit": 1}
	serve(frame(t, req), &out)
	if got := replies(t, &out); !strings.Contains(got[0]["message"].(string), "Cannot reach ldap://127.0.0.1:1") {
		t.Errorf("unreachable: %v", got[0])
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

func TestSetPassword(t *testing.T) {
	url, dn, password := os.Getenv("LDAP_TEST_URL"), os.Getenv("LDAP_TEST_BIND_DN"), os.Getenv("LDAP_TEST_BIND_PASSWORD")
	keyring.MockInit()
	typed := ""
	readPassword = func() (string, error) { return typed, nil }
	if err := setPassword("ldap://dc.example.org", "cn=x"); err == nil {
		t.Error("a plain ldap:// address elsewhere must be refused")
	}
	if err := setPassword("ldap://127.0.0.1:1", "cn=x"); err == nil || !strings.Contains(err.Error(), "empty password") {
		t.Errorf("empty password: %v", err)
	}
	typed = "x"
	if err := setPassword("ldap://127.0.0.1:1", "cn=x"); err == nil || !strings.Contains(err.Error(), "cannot reach") {
		t.Errorf("unreachable: %v", err)
	}
	if url == "" || dn == "" {
		t.Skip("LDAP_TEST_URL / LDAP_TEST_BIND_DN not set")
	}
	s, _ := parseServer(url)
	typed = "wrong-" + password
	if err := setPassword(url, dn); err == nil || !strings.Contains(err.Error(), "not stored") {
		t.Errorf("wrong password: %v", err)
	}
	if _, err := passwords.get(s, dn); err == nil {
		t.Error("a refused password must not be stored")
	}
	typed = password
	if err := setPassword(url, dn); err != nil {
		t.Fatal(err)
	}
	if got, _ := passwords.get(s, dn); got != password {
		t.Error("the accepted password was not stored")
	}
}
