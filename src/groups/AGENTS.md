<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-08 -->

# Automation Groups (Platform-Specific Packs)

Platform-specific automation templates and action libraries for WeChat, Douyin, WeCom, and Xiaohongshu.

## Subdirectories

| Directory | Purpose |
|-----------|---------|
| `wechat/` | **WeChat Automation** — atoms/ (reusable action atoms), packs/ (v1 packs), packs-v2/ (v2 packs), packages/ (structured packages) |
| `douyin/` | **Douyin Automation** — atoms/, packs/, packs-v2/ |
| `wecom/` | **WeCom (企业微信)** — packs/ (open chat, send message, etc.) |
| `xhs-web/` | **Xiaohongshu Web** — packages/post_content/, packs/ (feed, profile, composer) |

## WeChat Structure

```
wechat/
  atoms/                         # Action atoms (click, input, scroll, OCR)
  packages/
    accept_friend_request/       # Strategy: accept incoming friend request
    copy_contacts/               # Strategy: bulk export contacts
    extract_message_media/       # Strategy: download message attachments
    send_message/                # Strategy: send text/image/file
  packs/                         # v1 pack definitions (legacy)
  packs-v2/                      # v2 pack definitions (current)
  coord-map.yml                  # DPI/window coordinate mappings
  group.yml                       # Group metadata
  navigation.yml                 # Screen state transitions
  states.yml                      # WeChat UI state definitions
```

## WeCom Structure

```
wecom/
  packs/                         # Pack definitions
    open-chat.yml
    open-contacts.yml
    send-message.yml
    send-file.yml
    open-external-contacts.yml
    open-customer-profile.yml
    open-moments.yml
    go-back.yml
  coord-map.yml
  group.yml
  navigation.yml
  states.yml
```

## Xiaohongshu Web Structure

```
xhs-web/
  packages/
    post_content/                # Strategy: create and post content
  packs/
    open-feed.yml                # Navigate to feed
    like-note.yml                # Like a note/post
    follow-user.yml              # Follow a user
    send-comment.yml             # Post a comment
    open-composer.yml            # Open editor
    post-content.yml             # Submit post
    # ... and more
  preload.js                      # XHS web injection script
  coord-map.yml
  group.yml
  navigation.yml
  states.yml
```

## For AI Agents

### Adding a New Pack
1. Create `.yml` file in `{platform}/packs/` or `{platform}/packs-v2/`
2. Define steps with atoms, conditions, and branches
3. Register coordinates in `coord-map.yml`
4. Add screen state transitions in `states.yml`

### Modifying Atoms
- Atom definitions stored as JSON in `{platform}/atoms/`
- Each atom maps a reusable action (click at x,y; type text; wait; scroll)
- Visual atoms include base64-encoded template images for NCC matching

### Pack v1 vs v2
- **v1 packs**: YAML-based, simpler structure, no multi-branch support
- **v2 packs**: JSON-based, full scenario support with branches, loops, state transitions

## Dependencies

- Parent: `src/main/resolver/` (pack loader)
- Parent: `src/toolkit/visual-engine/` (template matching for atoms)
- Linked: `src/shared/anchor-studio-schema.ts` (Atom/Pack/Scenario types)

<!-- MANUAL: -->
