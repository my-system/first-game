# Security Specification — Aetheria Chronicles

## 1. Data Invariants
1. A CharacterProfile at `/characters/{userId}` can only be read, created, updated, or deleted by `request.auth.uid == userId`, with `ownerId == request.auth.uid` and zero PII fields.
2. A Guild at `/guilds/{guildId}` requires a verified user (`email_verified == true`), starts at `level == 1`, `exp == 0`, `memberCount == 1`, and must atomically create its leader member document at `/guilds/{guildId}/members/{leaderId}` (`existsAfter`).
3. Guild member subcollection `/guilds/{guildId}/members/{memberId}` enforces the Master Gate: parent guild must exist, self-join only creates `role == 'member'` while incrementing parent `memberCount` atomically, and only the guild leader can promote/demote other members between `officer` and `member`.
4. Guild messages at `/guilds/{guildId}/messages/{messageId}` strictly require active membership in `/guilds/{guildId}/members/{uid}`, and `type == 'announcement'` is restricted to `leader` or `officer`.
5. Every `allow list` rule evaluates `resource.data` (no blanket `isSignedIn()` list queries).
6. Every timestamp (`createdAt`, `updatedAt`, `joinedAt`) must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Shadow Field Injection on Character**: Creating `/characters/{uid}` with extra field `isAdmin: true`. -> Must return `PERMISSION_DENIED`.
2. **Owner Spoofing on Character**: Creating `/characters/{uid}` with `ownerId: "victim_uid"`. -> Must return `PERMISSION_DENIED`.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to create a guild. -> Must return `PERMISSION_DENIED`.
4. **Oversized Document ID Poisoning**: Creating `/guilds/{150_char_id}` or invalid characters `$../evil`. -> Must return `PERMISSION_DENIED`.
5. **Orphan Guild Creation (No Leader Member)**: Creating `/guilds/g1` without batch-creating `/guilds/g1/members/{uid}`. -> Must return `PERMISSION_DENIED`.
6. **Self-Assigned Leader Role on Join**: Joining an existing guild `/guilds/g1/members/{uid}` with `role: "leader"`. -> Must return `PERMISSION_DENIED`.
7. **Timestamp Forgery**: Creating a guild or message with client-supplied past timestamp `createdAt != request.time`. -> Must return `PERMISSION_DENIED`.
8. **Non-Member Chat Snooping**: Non-member reads or lists `/guilds/g1/messages`. -> Must return `PERMISSION_DENIED`.
9. **Member Posting Officer Announcement**: Regular `'member'` posts `type: "announcement"` to `/guilds/g1/messages`. -> Must return `PERMISSION_DENIED`.
10. **Value Poisoning on Guild Update**: Leader updates `motto` to a 500-char string or boolean. -> Must return `PERMISSION_DENIED`.
11. **Immutable Field Tampering**: Leader tries to rewrite `createdAt` or `leaderId` on `/guilds/g1`. -> Must return `PERMISSION_DENIED`.
12. **Arbitrary Guild EXP Spike**: Member tries to update guild `exp` by +999999 in a single write. -> Must return `PERMISSION_DENIED`.
