# 📞 Telecom & EPABX Pack Register Specification (`--telecom`)

> **Tier:** Product Pack (`packs/telecom/` + `:telecom-pack`) — **loaded ONLY when `--telecom` is passed.**
> **Dynamic Range:** `50000 - 59999` (`0xC350 - 0xEA5F`) inside `0x8000 - 0xFFFF` Dynamic User Space.

---

## १. Call Control & Media Registers (`50000 - 53010`)

| Decimal | Symbol (`TelecomRegSymbols`) | DSL Name | Type | Description |
|---:|---|---|---|---|
| `50000` | `REG_TC_CALL_STATE` | `call.state` | `UINT8` | `0`=Idle, `1`=Dialing, `2`=Ringing, `3`=Active, `4`=Ended |
| `50001` | `REG_TC_CALL_MODE` | `call.mode` | `UINT8` | `1`=Audio, `2`=Video |
| `50002` | `REG_TC_CALLER_EXT` | `call.callerExt` | `STRING` | Caller extension / peer ID |
| `50003` | `REG_TC_CALLEE_EXT` | `call.calleeExt` | `STRING` | Target extension / peer ID |
| `50004` | `REG_TC_CALL_DURATION_SEC` | `call.durationSec` | `INT32` | Elapsed call seconds |
| `50005` | `REG_TC_MIC_MUTE` | `call.micMute` | `BOOL` | `0`=Unmuted, `1`=Muted |
| `50006` | `REG_TC_SPEAKERPHONE` | `call.speaker` | `BOOL` | `0`=Earpiece, `1`=Speakerphone |
| `50007` | `REG_TC_DND_MODE` | `call.dnd` | `BOOL` | Do Not Disturb toggle |
| `50008` | `REG_TC_AUTO_ANSWER` | `call.autoAnswer` | `BOOL` | Auto-answer toggle |
| `50010` | `REG_TC_HOLD_STATE` | `call.hold` | `BOOL` | Call hold state |
| `50013` | `REG_TC_RINGTONE_ID` | `call.ringtone` | `UINT8` | Selected ringtone slot |
| `50014` | `REG_TC_RECORDING_STATE` | `call.recording` | `BOOL` | Call recording toggle |
| `50015` | `REG_TC_CALL_ACTION` | `call.action` | `UINT8` | `1`=Dial, `2`=Answer, `3`=Reject, `4`=Hangup |
| `50016` | `REG_TC_CALLER_NAME` | `call.callerName` | `STRING` | Display caller name |
| `50031` | `REG_TC_DIAL_DIGIT` | `call.dialDigit` | `UINT8` | Keypad digit input |
| `50032` | `REG_TC_DIAL_DEL` | `call.dialDel` | `UINT8` | Keypad backspace |
| `51000` | `REG_TC_VIDEO_ENABLED` | `call.videoEnabled` | `BOOL` | Local video toggle |
| `51004` | `REG_TC_VIDEO_FPS` | `call.videoFps` | `UINT8` | Video frame rate |
| `51006` | `REG_TC_CAMERA_FACING` | `call.cameraFacing` | `UINT8` | `0`=Back, `1`=Front |
| `51007` | `REG_TC_KEYFRAME_REQ` | `call.keyframe` | `UINT8` | Request IDR keyframe |
| `53010` | `REG_TC_MISSED_COUNT` | `call.missedCount` | `UINT16` | Missed calls counter |
