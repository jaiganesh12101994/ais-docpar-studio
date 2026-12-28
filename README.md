<p align="center"><img src="public/icon-192.png" width="96" alt="AIS logo"></p>

<h1 align="center">AIS-DocPar Studio</h1>

<p align="center">Edit a Tamil Word document and its English translation side by side.</p>

![AIS-DocPar Studio with a Tamil document on the left and its English translation on the right](docs/screenshot.png)

AIS-DocPar Studio opens the two `.docx` files of a translation next to each other and lines up their paragraphs, headings, lists and tables. You can edit both, keep their formatting the same, review each part, and save them back as Word files.

## Features

- **Two full editors.** Each side is a complete [Casual Docs](https://www.npmjs.com/package/@casualoffice/docs) editor with its own font, style and formatting toolbar.
- **Format sync.** With *Sync On*, formatting applied from the top ribbon goes to the matching part on both sides. Different fonts for Tamil and English are not treated as a mismatch.
- **Scroll sync.** Both sides scroll together, and it can be turned off.
- **Navigation and review.** List every matched part, search in Tamil or English, mark parts as draft, reviewed, approved or flagged, and see where the two sides drift apart.
- **Track changes.** Accept or reject changes one by one or all at once.
- **AI assistant (optional).** Check accuracy, polish both sides, translate either way, or audit the terminology of the whole document.
- **Word export.** Save the Tamil file, the English file, or one document with both languages in parallel.
- **Autosave.** Your work is saved on your computer as you type, and again when you close the window.
- **Light and dark mode.**

## Install on Windows

Download one of these from the [Releases page](https://github.com/jaiganesh12101994/ais-docpar-studio/releases/latest):

| File | What it does |
|---|---|
| `AIS-DocPar.Studio.Setup.<version>.exe` | Installs the app and adds shortcuts |
| `AIS-DocPar.Studio.Portable.<version>.exe` | Runs without installing. Documents are kept in `AIS-DocPar Studio Data` beside the file |

The files are not digitally signed, so Windows may show a SmartScreen warning the first time.

## Mouse and keyboard

| Action | Keys |
|---|---|
| Zoom the pages | `Ctrl` + mouse wheel |
| Scroll up and down | Mouse wheel |
| Scroll left and right | `Alt` or `Shift` + mouse wheel |
| Undo | `Ctrl` + `Z` |
| Redo | `Ctrl` + `Y` or `Ctrl` + `Shift` + `Z` |

## Set up the AI assistant

The editor works without AI. To use the assistant, connect at least one provider by signing in to its command-line tool or by adding an API key. **Engines** in the assistant panel shows what was found.

| Provider | Command-line tool | API key |
|---|---|---|
| Google Gemini | Antigravity CLI (`agy`) | `GEMINI_API_KEY` |
| Anthropic Claude | Claude (`claude`) | `ANTHROPIC_API_KEY` |
| OpenAI ChatGPT | Codex (`codex`) | `OPENAI_API_KEY` |

Put API keys in a file named `.env`; [.env.example](.env.example) lists the names. Where the file goes depends on how you run the app:

- **From the source code:** the project folder
- **Installed:** `%APPDATA%\AIS-DocPar Studio`
- **Portable:** the `AIS-DocPar Studio Data` folder

When you use the assistant, the text it works on and an outline of the document are sent to the provider you chose.

## Run from the source code

You need [Node.js](https://nodejs.org) 22.12 or newer.

```sh
npm install --legacy-peer-deps
npm run app
```

`npm run app` opens the app in its own window. After installing, you can also double-click `AIS-DocPar Studio.cmd`.

To use a browser instead, run `npm run dev` and open <http://localhost:3000>. This server can be reached by other devices on your network. To prevent that, add `HOST=127.0.0.1` to `.env`.

### Check your changes

```sh
npm run lint
npx tsx --test src/utils/*.test.ts src/casual/*.test.ts
```

### Build the Windows app

```sh
npm run package
```

This takes a few minutes and puts the installer and the portable version in `release/`.

## Project layout

| Path | Contents |
|---|---|
| `src/components/` | The interface: title bar, ribbon, panels and dialogs |
| `src/casual/` | Connects the two Casual Docs editors: matching parts, formatting and saving |
| `src/utils/` | Word export, scroll sync, zoom and fonts |
| `server.ts` | Local server for the app and the AI providers |
| `desktop/` | The Windows window, icons and packaging |

## Licence

[MIT](LICENSE). The packages this app uses, including Casual Docs, have their own licences.
