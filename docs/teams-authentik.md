# Writing teams to Authentik

Vault-X always read the Authentik groups: whoever is in `vaultx:<org>` or `vaultx:<org>/<team>` becomes
a member of that organization or team when logging in (see [authentik.md](authentik.md)). Now Vault-X
can also **create and fill** those groups. You then give access to an app like this:

1. Protect the app (catalog > *Protect with Authentik*, or the SSO migration) with access for a team,
   e.g. "team admin".
2. Put someone in that team in Vault-X (team > *Team members*).
3. On the same team page, card **Group in Authentik**: click **Apply**.

## The card "Group in Authentik"

On the page of a team and of an organization (only for administrators of the organization):

- **Create group** creates `vaultx:<org>/<team>`, with `vaultx:<org>` as parent (Vault-X creates that
  one too if it does not exist yet). An app bound to the whole organization then also lets every team
  member in.
- **To add in Authentik**: team members not in the group yet. **Apply** puts them in.
- **Only in the group in Authentik**: people you put in the group in Authentik itself, but who are not
  in the team in Vault-X (e.g. because they never logged in to Vault-X). Vault-X leaves them, unless you
  tick them.
- **Not linked**: whoever only logs in with a Vault-X password, or has no Authentik account.

## How Vault-X finds someone in Authentik

Through the OIDC subject of their login in Vault-X. With the provider's default subject mode ("hashed
user ID") that is the user's `uid` in Authentik. With another mode Vault-X looks at the pk, the uuid
or the user name. Vault-X never links on email: an email address is not unique in Authentik.

For this Vault-X's Authentik token needs `authentik_core.view_user`, `view_group`, `add_group`,
`add_user_to_group` and `remove_user_from_group` (the permission to change a group is not enough to
put someone in it). They are in the role *VaultX* of the blueprint
([toegang.md](toegang.md#vault-x-permissions-in-authentik)).

Everything is in the audit log (`authentik_group.create`, `authentik_group.sync`).

## Inviting someone (plugin `uitnodigen`)

You invite someone who has no Authentik account yet from the team page (or the organization page),
card **Invite someone** (only for administrators of the organization). Fill in the email address and
name if you like (they are then filled in; the person can still change them), choose how long the
invitation is valid (1, 3, 7, 14 or 30 days) and click **Create invitation**.

- Vault-X shows the link **once** to copy and pass on (mail, Signal, ...). It never goes into the
  database, the audit log, a log or a notification of Vault-X. Lost it? Revoke the invitation and make
  a new one.
- Whoever opens the link creates an account in Authentik themselves (user name, name, email and the
  password twice, without strength rules) and is signed in to Authentik at once. The account is in the
  team's group (`vaultx:<org>/<team>`, or `vaultx:<org>` for the organization); at the first sign-in
  to Vault-X the membership follows from it, as always. Open the link in a window where you are not
  signed in to Authentik: the flow is only for whoever is not signed in yet.
- The link works **once**: Authentik deletes the invitation as soon as someone uses it. Under *Open
  invitations* are the invitations not used yet, with until when they are valid and who made them;
  **Revoke** works at once. An expired invitation no longer works and disappears by itself (Authentik
  cleans them up).
- The group must already exist: create it first with the card *Group in Authentik* above.

Set up once in Authentik (as administrator):

1. Download the **blueprint** on the card (`vaultx-uitnodiging.yaml`, with the form in your language;
   also in the repository as
   [`deploy/authentik/vaultx-uitnodiging.yaml`](../deploy/authentik/vaultx-uitnodiging.yaml), in
   English) and import it in Authentik: `/if/admin/#/blueprints/instances` > **Import** > *File
   upload*. That creates the flow `vaultx-uitnodiging`: check the invitation, the form, create the
   account and sign in. An expression policy on the stage that creates the account puts the new user
   in the invitation's groups (the field `vaultx_groups` in the fixed data). Such a policy is code in
   Authentik: that is why you import the flow, and Vault-X's token cannot create a flow, stage or policy
   itself.
2. Add the role **VaultX uitnodigen** to the group `vaultx-serviceaccount` (see
   [toegang.md](toegang.md#vault-x-permissions-in-authentik)): read, create and revoke invitations.
3. Turn the plugin on: *Settings > Plugins* > *Invite through Authentik*. It is off by default,
   because it lets people create an account themselves.

The card says what is still missing (the flow, the group or a permission). Creating and revoking are
in the audit log (`authentik_invite.create` with the group, the number of days and the email address
if you filled it in; `authentik_invite.revoke`), and with ntfy on you get a notification for every new
invitation (without the link). Want to change the flow (e.g. an extra field or your own text)? Do it
in Authentik itself; importing again resets it to how Vault-X delivers it. On the server
`python -m app.cli authentik-invite-blueprint --lang en` shows the same blueprint.
