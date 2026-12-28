/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The connection to the directory failed, so there is no answer. Only this failure lets
// the people page show the results of an earlier search: a refused sign-in, a
// certificate that was not accepted or a missing helper has to be seen and solved.
export class UnreachableError extends Error {
  name = "UnreachableError";
}
