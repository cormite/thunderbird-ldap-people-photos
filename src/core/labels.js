/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Readable names for well-known attributes (keys in lower case), used by the detail
// view and by the contact note. Unknown attributes keep their LDAP name.
export const LABELS = [
  ["displayname", "Name"], ["givenname", "First name"], ["sn", "Surname"], ["title", "Job title"],
  ["department", "Department"], ["company", "Company"], ["manager", "Manager"], ["mail", "E-mail"],
  ["telephonenumber", "Phone"], ["mobile", "Mobile"], ["ipphone", "IP phone"],
  ["physicaldeliveryofficename", "Office"], ["streetaddress", "Street"], ["street", "Street"], ["l", "City"],
  ["st", "Province"], ["postalcode", "Postal code"], ["co", "Country"], ["wwwhomepage", "Web page"],
  ["description", "Description"], ["employeetype", "Employee type"], ["samaccountname", "Account"],
  ["userprincipalname", "User principal name"], ["memberof", "Member of"], ["homephone", "Home phone"],
  ["facsimiletelephonenumber", "Fax"], ["pager", "Pager"], ["othertelephone", "Other phone"],
  ["othermobile", "Other mobile"], ["lastlogon", "Last logon"], ["lastlogontimestamp", "Last logon"],
  ["pwdlastset", "Password last set"], ["accountexpires", "Account expires"], ["whencreated", "Created"],
  ["whenchanged", "Changed"], ["employeeid", "Employee ID"], ["employeenumber", "Employee number"],
  ["uid", "User ID"],
];
const KNOWN = new Map(LABELS);

// The readable label of an attribute (key in lower case), or the spelling given.
export const labelFor = (key, spelling) => KNOWN.get(key) ?? spelling;

// person.names keeps the directory's spelling for attributes without a label.
export const labelOf = (name, person) => labelFor(name, person?.names?.[name] ?? name);
