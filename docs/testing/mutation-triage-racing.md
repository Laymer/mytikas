# Racing mutation survivor review

These IDs are specific to the corrected five-suite run in [the measurement record](MUTATION.md). Line numbers refer to the merged racing sources at `98451f8`. On 2026-12-04 the owner accepted the recorded survivor risks for advisory bootstrap, with regression tests or documented equivalence to be addressed in follow-up. Timeouts and uncovered mutations have separate counts in the measurement record.

## `racing/assets/course.js`

| Mutant ID | Source range (line:column) | Operator | Replacement |
| ---: | --- | --- | --- |
| 8 | 11:9–11:12 | UnaryOperator | ` +15 ` |
| 10 | 12:8–12:11 | UnaryOperator | ` +45 ` |
| 19 | 21:25–21:38 | ArithmeticOperator | ` (x - 45) * 85 ` |
| 20 | 21:26–21:32 | ArithmeticOperator | ` x + 45 ` |
| 21 | 23:5–25:59 | ArithmeticOperator | ` (0.16 + 1.35 * exposed) * Math.sin(0.19 * x + 0.12 * z - 2.8 * t + seed) - (0.08 + 0.42 * exposed) * Math.sin(0.13 * z - 0.09 * x - 1.6 * t + seed * 0.7) ` |
| 22 | 23:5–23:77 | ArithmeticOperator | ` (0.16 + 1.35 * exposed) / Math.sin(0.19 * x + 0.12 * z - 2.8 * t + seed) ` |
| 23 | 23:6–23:27 | ArithmeticOperator | ` 0.16 - 1.35 * exposed ` |
| 25 | 23:40–23:76 | ArithmeticOperator | ` 0.19 * x + 0.12 * z - 2.8 * t - seed ` |
| 26 | 23:40–23:69 | ArithmeticOperator | ` 0.19 * x + 0.12 * z + 2.8 * t ` |
| 27 | 23:40–23:59 | ArithmeticOperator | ` 0.19 * x - 0.12 * z ` |
| 28 | 23:40–23:48 | ArithmeticOperator | ` 0.19 / x ` |
| 29 | 23:51–23:59 | ArithmeticOperator | ` 0.12 / z ` |
| 31 | 24:5–25:59 | ArithmeticOperator | ` (0.08 + 0.42 * exposed) / Math.sin(0.13 * z - 0.09 * x - 1.6 * t + seed * 0.7) ` |
| 32 | 24:6–24:27 | ArithmeticOperator | ` 0.08 - 0.42 * exposed ` |
| 34 | 25:16–25:58 | ArithmeticOperator | ` 0.13 * z - 0.09 * x - 1.6 * t - seed * 0.7 ` |
| 35 | 25:16–25:45 | ArithmeticOperator | ` 0.13 * z - 0.09 * x + 1.6 * t ` |
| 36 | 25:16–25:35 | ArithmeticOperator | ` 0.13 * z + 0.09 * x ` |
| 37 | 25:16–25:24 | ArithmeticOperator | ` 0.13 / z ` |
| 38 | 25:27–25:35 | ArithmeticOperator | ` 0.09 / x ` |
| 40 | 25:48–25:58 | ArithmeticOperator | ` seed / 0.7 ` |
| 58 | 46:82–46:87 | ArithmeticOperator | ` i * 2 ` |
| 62 | 50:8–50:30 | ArithmeticOperator | ` (slot % 4 - 1.5) / 2 ` |
| 63 | 50:9–50:25 | ArithmeticOperator | ` slot % 4 + 1.5 ` |
| 64 | 50:10–50:18 | ArithmeticOperator | ` slot * 4 ` |
| 65 | 51:8–51:37 | ArithmeticOperator | ` -3 + 3 * Math.floor(slot / 4) ` |
| 66 | 51:8–51:10 | UnaryOperator | ` +3 ` |
| 68 | 51:28–51:36 | ArithmeticOperator | ` slot * 4 ` |
| 80 | 69:34–69:52 | ArithmeticOperator | ` (s.z - g.z) / g.nz ` |
| 86 | 70:7–70:18 | EqualityOperator | ` before > 0 ` |
| 89 | 70:22–70:31 | EqualityOperator | ` after <= 0 ` |
| 91 | 71:13–71:39 | ArithmeticOperator | ` -before * (after - before) ` |
| 92 | 71:13–71:20 | UnaryOperator | ` +before ` |
| 93 | 71:24–71:38 | ArithmeticOperator | ` after + before ` |
| 94 | 72:10–72:77 | ArithmeticOperator | ` (x + f * (s.x - x) - g.x) * g.nz + (z + f * (s.z - z) - g.z) * g.nx ` |
| 95 | 72:10–72:42 | ArithmeticOperator | ` (x + f * (s.x - x) - g.x) / g.nz ` |
| 97 | 72:11–72:28 | ArithmeticOperator | ` x - f * (s.x - x) ` |
| 102 | 72:46–72:63 | ArithmeticOperator | ` z - f * (s.z - z) ` |
| 103 | 72:50–72:63 | ArithmeticOperator | ` f / (s.z - z) ` |
| 108 | 80:31–80:69 | ArithmeticOperator | ` 1 + clamp((x - 45) / 100, 0, 1) * 0.23 ` |
| 110 | 80:41–80:55 | ArithmeticOperator | ` (x - 45) * 100 ` |
| 111 | 80:42–80:48 | ArithmeticOperator | ` x + 45 ` |
| 114 | 84:10–87:25 | ArithmeticOperator | ` input.throttle * (14 + s.power * 0.5) - input.brake * 24 - 1.5 + s.speed * 0.34 ` |
| 115 | 84:10–86:14 | ArithmeticOperator | ` input.throttle * (14 + s.power * 0.5) - input.brake * 24 + 1.5 ` |
| 116 | 84:10–85:27 | ArithmeticOperator | ` input.throttle * (14 + s.power * 0.5) + input.brake * 24 ` |
| 118 | 84:28–84:46 | ArithmeticOperator | ` 14 - s.power * 0.5 ` |
| 119 | 84:33–84:46 | ArithmeticOperator | ` s.power / 0.5 ` |
| 120 | 85:11–85:27 | ArithmeticOperator | ` input.brake / 24 ` |
| 122 | 89:5–89:17 | ArithmeticOperator | ` 34 - s.power ` |
| 126 | 91:12–91:35 | ArithmeticOperator | ` input.steer * dt / 1.48 ` |
| 128 | 91:45–91:69 | MethodExpression | ` Math.max(1, s.speed / 5) ` |
| 129 | 91:57–91:68 | ArithmeticOperator | ` s.speed * 5 ` |
| 162 | 113:9–113:21 | EqualityOperator | ` d <= distance ` |
| 166 | 119:7–119:20 | ConditionalExpression | ` false ` |
| 167 | 119:7–119:20 | EqualityOperator | ` distance >= 17 ` |
| 169 | 119:22–123:4 | BlockStatement | ` {} ` |
| 170 | 120:11–120:44 | ArithmeticOperator | ` cx - (s.x - cx) * 17 / distance ` |
| 171 | 120:16–120:44 | ArithmeticOperator | ` (s.x - cx) * 17 * distance ` |
| 172 | 120:17–120:32 | ArithmeticOperator | ` (s.x - cx) / 17 ` |
| 173 | 120:18–120:26 | ArithmeticOperator | ` s.x + cx ` |
| 174 | 121:11–121:44 | ArithmeticOperator | ` cz - (s.z - cz) * 17 / distance ` |
| 175 | 121:16–121:44 | ArithmeticOperator | ` (s.z - cz) * 17 * distance ` |
| 176 | 121:17–121:32 | ArithmeticOperator | ` (s.z - cz) / 17 ` |
| 178 | 122:5–122:20 | AssignmentOperator | ` s.speed /= 0.96 ` |
| 180 | 127:7–127:37 | ArithmeticOperator | ` s.x + along * fx - across * fz ` |
| 181 | 127:7–127:23 | ArithmeticOperator | ` s.x - along * fx ` |
| 183 | 127:26–127:37 | ArithmeticOperator | ` across / fz ` |
| 184 | 128:7–128:37 | ArithmeticOperator | ` s.z + along * fz + across * fx ` |
| 185 | 128:7–128:23 | ArithmeticOperator | ` s.z - along * fz ` |
| 186 | 128:13–128:23 | ArithmeticOperator | ` along / fz ` |
| 188 | 133:21–133:25 | UnaryOperator | ` +1.6 ` |
| 189 | 135:23–135:27 | UnaryOperator | ` +0.8 ` |
| 190 | 136:18–136:50 | ArithmeticOperator | ` (bow + stern + right + left) * 4 ` |
| 193 | 136:19–136:30 | ArithmeticOperator | ` bow - stern ` |
| 195 | 137:22–137:43 | ArithmeticOperator | ` (s.vy - 12 * dt) / dt ` |
| 196 | 137:23–137:37 | ArithmeticOperator | ` s.vy + 12 * dt ` |
| 200 | 138:7–138:28 | EqualityOperator | ` free >= height + 0.025 ` |
| 202 | 138:14–138:28 | ArithmeticOperator | ` height - 0.025 ` |
| 205 | 140:13–140:20 | ArithmeticOperator | ` 12 / dt ` |
| 208 | 143:18–143:37 | ArithmeticOperator | ` (height - s.y) * dt ` |
| 209 | 143:19–143:31 | ArithmeticOperator | ` height + s.y ` |
| 210 | 143:39–143:41 | UnaryOperator | ` +7 ` |
| 212 | 147:3–147:78 | AssignmentOperator | ` s.pitch -= (Math.atan2(bow - stern, 3.2) - s.pitch) * (s.air ? 0.04 : 0.28) ` |
| 213 | 147:14–147:78 | ArithmeticOperator | ` (Math.atan2(bow - stern, 3.2) - s.pitch) / (s.air ? 0.04 : 0.28) ` |
| 214 | 147:15–147:53 | ArithmeticOperator | ` Math.atan2(bow - stern, 3.2) + s.pitch ` |
| 215 | 147:26–147:37 | ArithmeticOperator | ` bow + stern ` |
| 216 | 148:3–149:80 | AssignmentOperator | ` s.bank -= (Math.atan2(right - left, 1.6) - input.steer * 0.28 * grip - s.bank) * 0.22 ` |
| 217 | 149:5–149:80 | ArithmeticOperator | ` (Math.atan2(right - left, 1.6) - input.steer * 0.28 * grip - s.bank) / 0.22 ` |
| 218 | 149:6–149:72 | ArithmeticOperator | ` Math.atan2(right - left, 1.6) - input.steer * 0.28 * grip + s.bank ` |
| 219 | 149:6–149:63 | ArithmeticOperator | ` Math.atan2(right - left, 1.6) + input.steer * 0.28 * grip ` |
| 220 | 149:17–149:29 | ArithmeticOperator | ` right + left ` |
| 221 | 149:38–149:63 | ArithmeticOperator | ` input.steer * 0.28 / grip ` |
| 222 | 149:38–149:56 | ArithmeticOperator | ` input.steer / 0.28 ` |
| 226 | 153:9–153:24 | ConditionalExpression | ` true ` |
| 234 | 155:9–155:33 | EqualityOperator | ` offset * buoy.side >= 0.8 ` |
| 236 | 155:9–155:27 | ArithmeticOperator | ` offset / buoy.side ` |
| 237 | 155:37–155:66 | ConditionalExpression | ` true ` |
| 238 | 155:37–155:66 | EqualityOperator | ` Math.abs(offset) <= buoy.width ` |
| 242 | 158:16–158:18 | UnaryOperator | ` +1 ` |
| 248 | 162:26–162:48 | ConditionalExpression | ` true ` |
| 249 | 162:26–162:48 | EqualityOperator | ` Math.abs(offset) < 18 ` |
| 252 | 163:9–163:22 | ConditionalExpression | ` true ` |
| 253 | 163:9–163:22 | ConditionalExpression | ` false ` |
| 254 | 163:9–163:22 | EqualityOperator | ` s.buoy === -1 ` |
| 255 | 163:20–163:22 | UnaryOperator | ` +1 ` |

## `racing/rooms.js`

| Mutant ID | Source range (line:column) | Operator | Replacement |
| ---: | --- | --- | --- |
| 280 | 15:45–15:77 | StringLiteral | ` "" ` |
| 283 | 23:17–23:36 | ArithmeticOperator | ` Math.random() / 100 ` |
| 297 | 28:19–28:38 | StringLiteral | ` "" ` |
| 301 | 33:12–33:14 | UnaryOperator | ` +1 ` |
| 323 | 51:14–51:29 | ConditionalExpression | ` true ` |
| 326 | 52:16–52:57 | OptionalChaining | ` r.riders.find(other => !other.left).id ` |
| 337 | 57:7–57:26 | ConditionalExpression | ` false ` |
| 351 | 60:41–60:56 | ConditionalExpression | ` true ` |
| 353 | 63:9–63:70 | StringLiteral | ` "" ` |
| 357 | 67:32–69:6 | BlockStatement | ` {} ` |
| 374 | 78:11–78:34 | ConditionalExpression | ` true ` |
| 382 | 79:11–79:29 | ConditionalExpression | ` false ` |

## Reliability-integrated refresh

The 104 course and 12 room survivor rows above remain the original evidence. The refreshed report found 96 course and 12 room survivors, 10 uncovered and eight timeouts. Each listed risk remains tracked until a regression test or justified equivalence closes it. The room survivor IDs are unchanged. For the course, IDs 169–178 became uncovered; ID 75 is a new survivor. The covered/uncovered status is observational browser and Node coverage and does not earn kill credit.

Additional survivor 75 at 68:37 (ArithmeticOperator) replaces the expression with `(z - g.z) / g.nz`. Track this alongside the original risks.

Uncovered IDs from the refresh: 169, 170, 171, 172, 173, 174, 175, 176, 177, 178.
