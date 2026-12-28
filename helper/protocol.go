// Copyright 2026 Carlos Fernández San Millán.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package main

// Native messaging framing and the messages of docs/helper-protocol.md.
// Each message is a 32-bit length in native byte order (little endian on every
// platform Thunderbird ships for) followed by that many bytes of UTF-8 JSON.

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
)

const (
	protocolVersion = 1
	// Thunderbird refuses a message from the helper above 1 MiB
	// (webextensions.native-messaging.max-input-message-bytes). Batches stay well below.
	maxOutgoing = 1 << 20
	batchBytes  = 512 << 10
	// Requests are small; anything larger is not from the add-on.
	maxIncoming = 64 << 10
)

type request struct {
	Protocol   int      `json:"protocol"`
	Type       string   `json:"type"`
	URL        string   `json:"url"`
	BindDN     string   `json:"bindDn"`
	Filter     string   `json:"filter"`
	Attributes []string `json:"attributes"`
	Limit      int      `json:"limit"`
}

// Attribute values are base64 strings, as the add-on's Experiment returns them.
type entry map[string][]string

type helloReply struct {
	Type     string `json:"type"`
	Version  string `json:"version"`
	Protocol int    `json:"protocol"`
}

type entriesReply struct {
	Type    string  `json:"type"`
	Entries []entry `json:"entries"`
}

type doneReply struct {
	Type      string `json:"type"`
	Truncated bool   `json:"truncated"`
}

// Code is set for one kind of error only, codeUnreachable: the connection failed, so
// the directory gave no answer.
type errorReply struct {
	Type    string `json:"type"`
	Message string `json:"message"`
	Code    string `json:"code,omitempty"`
}

const codeUnreachable = "unreachable"

func readMessage(r io.Reader) (*request, error) {
	var size uint32
	if err := binary.Read(r, binary.LittleEndian, &size); err != nil {
		return nil, err // io.EOF when Thunderbird closes the port
	}
	if size > maxIncoming {
		return nil, fmt.Errorf("request of %d bytes is larger than %d", size, maxIncoming)
	}
	body := make([]byte, size)
	if _, err := io.ReadFull(r, body); err != nil {
		return nil, err
	}
	var req request
	if err := json.Unmarshal(body, &req); err != nil {
		return nil, fmt.Errorf("%w: %v", errNotJSON, err)
	}
	return &req, nil
}

var (
	errTooLarge = errors.New("message larger than Thunderbird accepts")
	errNotJSON  = errors.New("request is not valid JSON")
)

func writeMessage(w io.Writer, v any) error {
	body, err := json.Marshal(v)
	if err != nil {
		return err
	}
	if len(body) > maxOutgoing {
		return errTooLarge
	}
	if err := binary.Write(w, binary.LittleEndian, uint32(len(body))); err != nil {
		return err
	}
	_, err = w.Write(body)
	return err
}

func writeError(w io.Writer, message string) error {
	return writeMessage(w, errorReply{Type: "error", Message: message})
}

// writeFailure reports why a search failed, as a sentence and, where it applies, a code.
func writeFailure(w io.Writer, failure error) error {
	reply := errorReply{Type: "error", Message: capitalise(failure.Error()) + "."}
	var u unreachable
	if errors.As(failure, &u) {
		reply.Code = codeUnreachable
	}
	return writeMessage(w, reply)
}
