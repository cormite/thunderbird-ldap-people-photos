# Proposal: photos in Thunderbird's own LDAP address books

Draft comment for [bug 533552](https://bugzilla.mozilla.org/show_bug.cgi?id=533552),
*Address book does not show photos from LDAP* (MailNews Core › LDAP Integration, open
since 2009). If Thunderbird showed directory photos itself, LDAP users would get them
without any add-on, and the standard edition of this add-on would not need its helper
for photos.

---

**Proposed comment**

> This bug is still valid in Thunderbird 161, and since the address book moved to vCard
> storage there is a fairly contained way to fix it. I maintain an add-on that copies
> LDAP and Active Directory people into a local book with their photos
> (https://github.com/cormite/thunderbird-ldap-people-photos), so I have been through
> the relevant code and would be glad to help with a patch.
>
> Where it breaks today: `AbLDAPAttributeMap.setCardPropertiesFromLDAPMessage` reads
> every mapped attribute with `nsILDAPMessage.getValues()`, which decodes values as UTF-8
> text. Binary attributes such as `jpegPhoto` (RFC 2798) and Active Directory's
> `thumbnailPhoto` do not survive that, and no default `attrmap` pref asks for them, so
> the attributes are never requested in the first place.
>
> A possible fix, in four small steps:
>
> 1. Add a default pref, for example
>    `ldap_2.servers.default.attrmap.Photo = "thumbnailPhoto,jpegPhoto"`, so the photo
>    attributes are requested along with the other mapped ones (the map's
>    `getAllCardAttributes()` covers them), in searches and in offline replication.
>    Administrators can change the order or the attribute per directory, as with the
>    other mappings.
> 2. In `setCardPropertiesFromLDAPMessage`, treat the `Photo` property separately: read
>    the first present attribute with `getBinaryValues()`, keep the value only if its
>    leading bytes identify JPEG or PNG (`VCardUtils.imageTypeFromBase64` already does this
>    for vCard 3 photos), and store it as a vCard `PHOTO` with a `data:image/…;base64,`
>    value. `AddrBookCard.photoURL` already returns such values unchanged, so
>    whatever displays `photoURL`, such as the contact card, should show the picture
>    without further changes.
> 3. Apply a size cap (Active Directory limits `thumbnailPhoto` to 100 KB; something like
>    256 KB would be safe) so an unusually large attribute cannot bloat search results or
>    the replicated offline database.
> 4. Tests: an LDAP search fixture with a JPEG, a PNG, a non-image value and an oversize
>    value, checking `photoURL` for each, plus one replication test.
>
> Bug 536053 (LDIF export drops the photo) would then mostly follow, since the photo is
> an ordinary vCard property.
>
> Does this direction sound acceptable to the address book module owners? If so I can
> attach a first patch.

---

## Notes for whoever posts it

- Every code reference above was checked against Thunderbird 161's `omni.ja`:
  `modules/AbLDAPAttributeMap.sys.mjs` (`setCardPropertiesFromLDAPMessage` uses
  `getValues`), `modules/LDAPDirectoryQuery.sys.mjs` (`_onLDAPSearchEntry` calls it),
  `modules/AddrBookCard.sys.mjs` (`photoURL` passes `data:image/` values through) and the
  default `ldap_2.servers.default.attrmap.*` prefs (none for photos).
- Not checked: where the search URL's attribute list is filled from the map. The
  JavaScript modules only read `ldapUrl.attributes`; the code that sets it is outside
  `omni.ja` (probably C++ in `nsAbLDAPDirectory`). The comment is worded so it does not
  depend on that detail, but a patch would need to confirm it.
- The offer to attach a patch commits the poster to writing one. Remove that sentence if
  that is not the plan.
- Post as a Bugzilla comment from the poster's own account; mention this add-on only as
  context, not as promotion.
