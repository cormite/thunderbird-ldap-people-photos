// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Command ldap-people-photos-helper reads an LDAP directory for the Thunderbird add-on
// "LDAP People with Photos" through native messaging. Run without a command by
// Thunderbird; run with a command by a person to install it or store a password.
package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	"golang.org/x/term"
)

// version is set at build time: -ldflags "-X main.version=<release version>".
var version = "dev"

const usage = `ldap-people-photos-helper %s
Reads an LDAP directory for the Thunderbird add-on "LDAP People with Photos".

Commands:
  install [--system]                 register the helper with Thunderbird (--system: for every user)
  uninstall [--system]               remove that registration
  set-password <server> <bind-dn>    check a password against the server and store it in the system keychain
  forget-password <server> <bind-dn> remove a stored password
  version                            print the version

<server> is the address from the add-on's settings, e.g. ldaps://dc01.example.org:636
`

// serve answers requests from Thunderbird until it closes the port.
func serve(r io.Reader, w io.Writer) error {
	for {
		req, err := readMessage(r)
		if errors.Is(err, io.EOF) {
			return nil
		}
		if errors.Is(err, errNotJSON) {
			// The frame was read whole, so the next one can still be read.
			if werr := writeError(w, capitalise(err.Error())+"."); werr != nil {
				return werr
			}
			continue
		}
		if err != nil {
			_ = writeError(w, err.Error())
			return err
		}
		switch req.Type {
		case "hello":
			err = writeMessage(w, helloReply{Type: "hello", Version: version, Protocol: protocolVersion})
		case "search":
			if serr := search(w, req); serr != nil {
				err = writeError(w, capitalise(serr.Error())+".")
			}
		default:
			err = writeError(w, fmt.Sprintf("Unknown request %q.", req.Type))
		}
		if err != nil {
			return err
		}
	}
}

func capitalise(s string) string {
	if s == "" {
		return s
	}
	return strings.ToUpper(s[:1]) + s[1:]
}

// readPassword is replaced in tests.
var readPassword = func() (string, error) {
	fd := int(os.Stdin.Fd())
	if !term.IsTerminal(fd) {
		return "", errors.New("set-password must be run in a terminal, so the password is typed and not shown")
	}
	fmt.Fprint(os.Stderr, "Password (not shown): ")
	raw, err := term.ReadPassword(fd)
	fmt.Fprintln(os.Stderr)
	return string(raw), err
}

func setPassword(address, bindDN string) error {
	s, err := parseServer(address)
	if err != nil {
		return err
	}
	if strings.TrimSpace(bindDN) == "" {
		// RFC 4513 5.1.2: a bind with an empty name and a password is unauthenticated,
		// and many servers accept it whatever the password says.
		return errors.New("enter the bind DN from the add-on's settings; without one the add-on signs in anonymously and needs no password")
	}
	password, err := readPassword()
	if err != nil {
		return err
	}
	if password == "" {
		return errors.New("an empty password would be an anonymous bind; leave the bind DN empty in the add-on instead")
	}
	conn, err := dialer(s)
	if err != nil {
		return explain(err, s)
	}
	defer conn.Close()
	if err := conn.Bind(bindDN, password); err != nil {
		return fmt.Errorf("not stored: %w", explain(err, s))
	}
	if err := passwords.set(s, bindDN, password); err != nil {
		return fmt.Errorf("the server accepted the password, but the system keychain refused to store it: %v", err)
	}
	fmt.Printf("Sign-in works. The password for %s on %s is stored in the system keychain.\n", bindDN, s.Address())
	return nil
}

func forgetPassword(address, bindDN string) error {
	s, err := parseServer(address)
	if err != nil {
		return err
	}
	found, err := passwords.forget(s, bindDN)
	if err != nil {
		return err
	}
	if found {
		fmt.Printf("Removed the password for %s on %s from the system keychain.\n", bindDN, s.Address())
	} else {
		fmt.Printf("No password was stored for %s on %s.\n", bindDN, s.Address())
	}
	return nil
}

func run(args []string) error {
	command := ""
	if len(args) > 0 {
		command = args[0]
	}
	system := len(args) > 1 && args[1] == "--system"
	switch {
	case command == "install":
		return install(system)
	case command == "uninstall":
		return uninstall(system)
	case command == "set-password" && len(args) == 3:
		return setPassword(args[1], args[2])
	case command == "forget-password" && len(args) == 3:
		return forgetPassword(args[1], args[2])
	case command == "version":
		fmt.Println(version)
		return nil
	case command == "" || strings.HasSuffix(command, ".json") || strings.Contains(command, "@"):
		// Thunderbird starts the helper with the manifest path and the add-on id as arguments.
		if term.IsTerminal(int(os.Stdin.Fd())) {
			fmt.Printf(usage, version)
			return nil
		}
		return serve(os.Stdin, os.Stdout)
	default:
		fmt.Fprintf(os.Stderr, usage, version)
		return errors.New("unknown command or wrong number of arguments")
	}
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "ldap-people-photos-helper:", err)
		os.Exit(1)
	}
}
