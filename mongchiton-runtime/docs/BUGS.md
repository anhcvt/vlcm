# Bug list

Bugs found while playing, fixed one at a time. Each entry keeps the player's report (in Vietnamese,
as reported), what was found, and its status. Newest reports go at the bottom with the next number.

Status: `open` (not looked at) · `investigating` · `cause found` · `fixed` (with the commit) ·
`not a bug` (works as the original does; reason given) · `needs decision` (the user picks).

| # | Report | Status |
|---|---|---|
| 1 | Tiệm thuốc Lưu Thủ Nghĩa không mua được | fixed (checked in game) |
| 2 | Vừa vào đã có sẵn kỹ năng Thuần Dương Kiếm Quyết | fixed |
| 3 | Chuột đánh 1 phát là chết | fixed (local rule: 2 damage per hit) |
| 4 | Thiếu icon: bùa mở rương, sữa ngựa... | local items fixed; publisher part open |
| 5 | Không có gói quà tân thủ | needs decision |
| 6 | Quái di chuyển giật cục | open |
| 7 | Động tác đánh không chân thật | open |
| 8 | Không có con trỏ bàn tay khi di chuột lên vật phẩm | open |
| 9 | Đồ rơi xuống đất (trừ vàng) không có hình, không bấm nhặt được | needs decision |
| 10 | Bấm vào điểm truyền tống không qua được cổng (Tương Dương → Chung Nam Sơn 2) | fixed (checked in game) |
| 11 | Bấm tự đi tới mục tiêu nhiệm vụ thì quái ở đó biến mất hết | open |
| 12 | Cấp yêu cầu bắt ngựa sai (Hắc Mã 10, Xích Thố 20, Đích Lô 30) | fixed |

---

## 1. Tiệm thuốc Lưu Thủ Nghĩa không mua được

- **Report:** "Tiệm thuốc chỗ Lưu Thủ Nghĩa không bấm mua thuốc được."
- **Reproduced:** Chung Nam Sơn 2 (20001), NPC 1030 "Thuốc". The shop panel opens with the "Thuốc" tab
  and an empty list.
- **Cause:** the server sends the right list (S246: Quy Đơn, Thủy Đơn, Ninh Hoàn, Tuyết Hoàn, Linh
  Lộ, Thạch Lộ, Cỏ Khô from `publisher/shop-items.json`). But the client's NPC shop panel
  (`chunk-ZA7VZY6M` `buildList`) drops every row whose item definition it does not hold, and it
  never asks for one (no `askDefs` call, unlike mail or achievements). These publisher items are
  not in the login definitions, so every row was dropped.
- **Fix:** C266 now sends the missing S240 definitions (and S1442 quality colours) through the
  existing `held()` helper before the S246 list (`server/src/gameplay/inventory.cjs`).
- **Status:** fixed. Checked in the game: the shop lists all 7 goods with icons and prices, and
  buying one Quy Đơn takes 20 copper. Test: `publisher.test.cjs` "opening a shop sends the S240
  defs...". Not committed yet.

## 2. Kỹ năng phái có sẵn khi tạo nhân vật

- **Report:** "Vừa vào đã có sẵn kỹ năng Thuần Dương Kiếm Quyết, không chắc các môn phái khác có
  bị không."
- **Cause:** all four sects are affected. `gameplay.cjs init()` gives every role its sect's level-1
  skill (`needLevel 1, mode 1`: Vi Đà Côn Pháp 51011, Thuần Dương Kiếm Quyết 51021, Phi Yến Hàn
  Quyết 51031, Phân Hoa Phất Liễu 51041). In the original, that skill's **book** is the reward of
  main quest 4050 "Xua Đuổi Cáo Trắng" (per sect, `rewards[].party`), and Ngô Mãn Nguyệt's text says
  you learn it by reading the book.
- **Second problem found:** there is no "use a skill book → learn the skill" path. The book item
  (e.g. 51021, kind 5, `book` field of the skill) goes to the bag and using it answers "Vật phẩm gốc
  đã có trong túi; hiệu ứng sử dụng này chưa được triển khai". The player's own save holds the
  51021 book unused in slot 106.
- **Fix:** (a) using a skill book (any of the 55 skills with a `book`) teaches the skill when the
  sect matches, the level is reached and it is not known yet; the book is consumed and an attack
  skill takes the first free quick-bar slot (`gameplay.cjs skillBook`). Otherwise a notice says why
  and the book stays. (b) New roles no longer get the sect skill at creation; Đánh Thường 50000
  stays. Saved characters keep what they know.
- **Tests:** `skill-book.test.cjs`. Three spawning tests that cast 51011 with a fresh role now cast
  Đánh Thường instead (`multiplayer`, `jump-network`, `protocol`).
- **Status:** fixed, not checked in game, not committed.

## 3. Chuột chết sau 1 đòn

- **Report:** "Chuột đánh 1 phát là chết?", then: "Sát thương lên Chuột chỉ có 2 thôi" (in the
  original, a hit on a Chuột deals 2).
- **Finding:** the Chuột HP is right: cfgId 5001 at Chung Nam Sơn 2 was captured with maxHp 10. The
  whole family (5001-5013) is level 5/15/25/35/45 with HP 10/30/50/70/90, so at 2 per hit a Chuột
  takes as many hits as its level. The server dealt normal damage instead (Đánh Thường at level 1:
  60), so one hit killed it. The original capture (`captured/full-capture.json`, scene 20001)
  counts 292 S109 hits but keeps no bodies, so the figure 2 is the user's observation.
- **Fix (LOCAL rule):** every hit on a monster named "Chuột" removes 2 HP: skills, Đánh Thường,
  double hits, ám khí, its damage-over-time ticks and mount attacks (`gameplay.cjs` `FIXED_HIT`,
  `hitDamage`). Chuột Mê Cung (13033) is not affected.
- **Side note:** the local EXP rule (`35 + level × 15`) gives a Chuột 110 EXP, more than a Cáo
  Trắng (65). Could be changed if wanted.
- **Test:** `fixed-hit.test.cjs`.
- **Status:** fixed, not checked in game, not committed.

## 4. Thiếu icon vật phẩm

- **Report:** "Nhiều icon bị thiếu. Ví dụ: bùa mở rương, sữa ngựa, ..."
- **How the client draws a bag icon:** `/res/data/ico_big/ico<iconBig>.png`.
- **Cause, part 1 (local items):** items the repo authored itself use placeholder icons that do not
  exist in the mirror: `4003` (Kim Sang Dược, Nội Lực Đan, Sữa Ngựa, Cỏ Thú Cưỡi, the four horse
  gear pieces, Bùa May Mắn, all "(local)"), `3138`/`3312`/`4000` (Tân Thủ and VIP gear). 19 local
  items in all. In the player's bag: slots 107-109.
- **Cause, part 2 (publisher items):** about 125 publisher catalog items point at an `iconBig` whose
  file is not in the mirror (not fetched, or absent on the CDN). The original Bùa Mở Rương (1013,
  icon 2258) and Sữa Ngựa (30402, icon 3275) do have their files.
- **Fix (part 1):** each of the 17 local items borrows the icon pair of its closest original item
  (`inventory.cjs` `BORROWED_ICONS`, original noted per row; for example Sữa Ngựa (local) uses the
  original Sữa Ngựa 30402). Test: `item-assets.test.cjs` "every local item draws a mirrored bag icon".
- **Still open (part 2):** the publisher catalog items whose icon file is not in the mirror. Next
  step: `fetch-assets.cjs` for those ids (needs the network) and list what the CDN lacks.

## 5. Không có gói quà tân thủ

- **Report:** "Không có sẵn gói quà tân thủ."
- **Finding:** the catalog has the original level gift bags (Túi Quà Cấp 5, 10, 15 ... kind 11,
  7100-7110+), but nothing gives them out, opening a kind-11 bag is not implemented, and their
  contents are not in any captured table.
- **Needs decision:** what a new character should receive (which bags, and what each bag holds).
  The contents would be a local rule.

## 6. Quái di chuyển giật cục

- **Report:** "Quái di chuyển dật cục."
- **Status:** open. To check: monster AI step timing against the speed field of S105.

## 7. Động tác đánh không chân thật

- **Report:** "Động tác đánh không chân thật."
- **Status:** open. Needs a closer description or a recording: which character, which skill.

## 8. Con trỏ chuột

- **Report:** "Chưa có hover cho con trỏ chuột, khi di vào các vật phẩm cần hiện bàn tay."
- **Status:** open. To check: the client's own cursor CSS and whether its cursor images are in the
  mirror.

## 9. Đồ rơi không có hình

- **Report:** "Các món đồ rớt xuống đất (trừ vàng) cũng chưa có hình ảnh thể hiện nên không bấm vào
  được."
- **Cause:** the client (`main.js` `Yg`) draws a ground item as the effect `eid<avatar>` plus its
  name label; avatar ≤ 0 draws the label only. The server sends 0 for every item
  (`drop-rules.json` `itemAvatar` 0, `item-assets.json` `ground.item` 0): no item ground sprite exists
  in any client table or capture, and no original S250 for an item was captured. Money shows because
  the client swaps in its own coin pile (eid2828-2830). The click area is a small box around the
  tile (±20 px across, 40 px up, 12 px down), so with no sprite there is little to aim at.
- **Needs decision:** (a) serve-time client patch that draws the item's own bag icon on the ground
  when avatar is 0 (looks right, more work); (b) send one generic effect sprite for every item
  (quick, but no original sprite is known, so it would be a stand-in).

## 10. Không về được Chung Nam Sơn 2 từ Tương Dương

- **Report:** "Tôi vừa chuyển qua Tương Dương nhưng không quay về lại được Chung Nam Sơn 2", then:
  "bấm vào vị trí truyền tống không được, thế nhưng click vào nhiệm vụ đang ở Chung Nam Sơn 2 thì
  lại được".
- **Data:** Tương Dương (20002) portal 2059 at (11, 80) → 20001. Its tiles are walkable.
- **Cause:** a client gap, so every portal is affected, not just this one. Clicking a portal calls
  `usePortal` (`chunk-RULH24N7`), which only walks there; it sends C10051 Transport only when the
  player is already within 1 tile. `onMainArrive` sends nothing, and the server gets no "arrived"
  packet (routes are sent up to 120 tiles ahead). So one click never crossed; a second click while
  standing on the portal did. Keyboard walking (`checkPortalPull`) and the quest route (`main.js`
  `beginHop`) send Transport themselves, which is why the quest link worked.
- **Fix:** two serve-time client patches (`client-patches.cjs` `portal-click-walk`,
  `portal-click-arrive`): remember the clicked portal in `arrive` and send Transport on arrival when
  within 1 tile. Any other move resets `arrive`, so walking elsewhere cancels it. The server check
  (role within 1 tile of the portal) is unchanged.
- **Status:** fixed. Checked in the game: one click on the Chung Nam Sơn 2 portal in Tương Dương
  crosses. Not committed.

## 11. Quái biến mất khi tự đi tới mục tiêu nhiệm vụ

- **Report:** "Khi bấm tự di chuyển tới mục tiêu nhiệm vụ thì quái tại chỗ tự nhiên biến mất hết."
- **Status:** open.

## 12. Cấp yêu cầu bắt ngựa

- **Report:** "Level yêu cầu bắt ngựa đang bị sai: Hắc Mã cần lv 10, Xích Thố cần lv 20, Đích Lô cần
  lv 30."
- **Cause:** capture (C354) had no level check, wild horses were sent with level 1 (the `[LV1]` label),
  and Xích Thố / Đích Lô have no captured stat sample, so they borrowed Hắc Mã's, including its
  `useLevel` 10.
- **Fix:** `mount-rules.json` `useLevel` per horse id: Hoàng Mã 1 and Hắc Mã 10 are captured values;
  Xích Thố 20 and Đích Lô 30 are the user's figures (recorded in `useLevelSource`). Catching needs
  that level ("Cần đạt cấp 20 mới bắt được Xích Thố (Thường)."), the wild horse's `[LV]` label shows
  it (a local choice), and owned mounts show it, saved ones included.
- **Not changed:** riding has no level check (the existing check is `level < 1`). Say if riding
  should need the same level.
- **Tests:** `mounts.test.cjs`. Two capture tests now use a level-10 role.
- **Status:** fixed, not checked in game, not committed.
