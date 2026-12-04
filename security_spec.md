# Security Specification — LectureNote AI

## 1. Data Invariants

1. **PII Isolation**: User email addresses and private preferences reside strictly in `/users/{uid}/private/info` and are readable/writable only by `uid == request.auth.uid`. Public discovery and leaderboard queries operate exclusively on `/publicProfiles/{uid}`, which stores zero PII.
2. **Username Ownership & Uniqueness**: Every `/usernames/{username}` reservation document enforces `!exists(...)` on creation and binds `uid == request.auth.uid`, preventing takeover or spoofing.
3. **Course-to-Folder-to-Note Integrity**: Every `/folders/{folderId}` verifies on creation/update that the referenced `courseId` exists and is owned by `request.auth.uid`. Every `/notes/{noteId}` verifies `courseId == "unfiled"` or ownership of the referenced `/courses/{courseId}`. Subcollections (`/notes/{noteId}/quizzes/{quizId}` and `/notes/{noteId}/chatMessages/{msgId}`) enforce the Master Gate by fetching `/notes/{noteId}` and checking `ownerId == request.auth.uid`.
4. **Peer Note Sharing Terminal State**: `/noteShares/{shareId}` can only be created by the verified owner of `noteId` (`senderUid == request.auth.uid`), targeting an existing `recipientUid != request.auth.uid` with `status == 'pending'`. Only `recipientUid` may transition `status` to `'accepted'` or `'declined'`, and once non-pending, the record is locked against further state changes.
5. **Study Pact Integrity**: `/studyPacts/{pactId}` requires `memberUids.size() == 2` with distinct UIDs, verified partner existence, and action-scoped updates so partners can only update their own study date, accept/decline a pending invite, or send a nudge.
6. **Temporal & ID Hardening**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars) and all `createdAt`/`updatedAt` timestamps must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Identity Spoofing on Course Creation**: Creating `/courses/c1` with `ownerId: "victim_uid"` while authenticated as `"attacker_uid"`. -> **PERMISSION_DENIED**
2. **Shadow Field Injection on Public Profile**: Updating `/publicProfiles/attacker_uid` with an undeclared field `isVerifiedAdmin: true`. -> **PERMISSION_DENIED**
3. **Cross-User PII Read**: Authenticated `"attacker_uid"` reading `/users/victim_uid/private/info`. -> **PERMISSION_DENIED**
4. **Orphaned Folder Injection**: Creating `/folders/f1` referencing a non-existent or victim-owned `courseId`. -> **PERMISSION_DENIED**
5. **Subcollection Master-Gate Bypass**: `"attacker_uid"` creating `/notes/victim_note_id/quizzes/q1` even with `ownerId: "attacker_uid"`. -> **PERMISSION_DENIED**
6. **Forged Timestamp Manipulation**: Creating `/notes/n1` with a backdated `createdAt` instead of `request.time`. -> **PERMISSION_DENIED**
7. **ID Poisoning**: Creating `/courses/../../../etc/passwd` or a 500-character ID. -> **PERMISSION_DENIED**
8. **Sender Self-Accepting Note Share**: `"sender_uid"` updating `/noteShares/s1` to `status: "accepted"` on behalf of the recipient. -> **PERMISSION_DENIED**
9. **Terminal State Re-opening on Note Share**: Recipient changing an already `'declined'` `/noteShares/s1` back to `'accepted'` or modifying `noteContent`. -> **PERMISSION_DENIED**
10. **Blanket Unscoped Query Scraping**: Querying `/notes` or `/courses` without scoping to `ownerId == request.auth.uid`. -> **PERMISSION_DENIED**
11. **Study Pact Streak Inflation**: Member updating `/studyPacts/p1` with `pactStreak: 999` (bypassing `<= existing + 1`) or altering the partner's `lastStudyDate`. -> **PERMISSION_DENIED**
12. **Username Hijacking**: Creating `/usernames/taken_name` when it already exists or with `uid != request.auth.uid`. -> **PERMISSION_DENIED**
