# Forma3D settings

Click the toolbar gear or choose **App settings** from the project menu. **Save changes** applies preferences across projects. **Reset section** restores the current section’s defaults when you save.

## Blender

Scene exports and PNG renders require Blender 5.2. Choose `blender.exe` and click **Test connection** to verify the version and list Cycles devices. **Automatic** prefers a compatible GPU and falls back to the CPU. For portable Blender, set `FORMA_BLENDER` to the executable’s full path before starting the server.

## Storage

- **Project folder** defaults to `data/`. Choose an empty local folder or a workspace containing `workspace.json`. Switching reloads the editor and leaves existing files in place. Back up the entire folder, including media and revisions.
- **Export folder** defaults to `exports/` and receives Blender scenes and PNGs. Your browser handles ZIP downloads.
- **Clear cache** removes finished Blender job records from the active workspace immediately after confirmation. Projects, media, backups and exports stay on disk.

## Auto-save

Choose how long to wait after the last edit. Press **Ctrl+S** to save immediately and wait for **Saved locally** before closing. **Backups to keep** applies to the whole workspace. Lowering it removes older backups on the next project save.

To recover a project, open **Review autosaves**, choose a timestamp, then select **Restore → Restore version**. Forma3D keeps the previous version in **History**.

## Assets

Select the local library folder containing `public/` and `studio/`. Click **Check library** to see installed packages and missing files. The studio template also needs the original editor calibration files. You can work with imported models without these packs.

## General

Choose English or Spanish, a light or dark theme, or the system theme. Set the project to open at startup or resume the last active one.

## Graphics

Adjust viewport quality, frame rate, shadows and anti-aliasing. For smoother interaction, try **Performance** and disable shadows. Blender renders use separate settings.

## Export

Choose a default format and filename pattern. PNGs use the current camera, with a longest edge of 960 or 2400 pixels. You can change the format and resolution in **Export**.

Choose **Export → Workflow package (.zip) → Download ZIP** for the brief, project settings, notes, prompts and attached files. **Review the ZIP before sharing.** It includes hidden parts. Studio templates and libraries stay local.

## Privacy

**Local-only mode** is on by default. It blocks external generation and API key checks and hides external service links. **Local app access** separately controls the optional [MCP bridge](mcp.md). Choose **Blocked** to disable access through the bridge.

In **API keys**, key changes take effect immediately. Session keys expire when the server stops. Windows can remember keys under your account. Online generation requires turning off local-only mode, saving the change and confirming an image upload that may cost provider credits.

## About

Find the Forma3D version, bdibranding LLC credit and third-party license notices.
