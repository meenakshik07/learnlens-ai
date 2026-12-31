# LearnLens

LearnLens helps first-generation Indian college students (starting with ECE) understand English technical course material by turning uploaded chapters into simplified study notes, Tamil, Malayalam, and Hindi translations (with English technical terms preserved), section-by-section audio narration, concept mind maps, and grounded practice quizzes.

**Core principle:** Change the language and format, never the technical meaning. Keep English technical terms visible alongside the Tamil, Malayalam, or Hindi text.

## Running Locally on Windows

1. **Install Node.js LTS**
   - Download the **LTS** installer for Windows from [https://nodejs.org](https://nodejs.org).
   - Run the installer using the default options.
   - Open **Command Prompt** or **PowerShell** and confirm it installed:
     ```powershell
     node -v
     npm -v
     ```

2. **Copy `.env.example` to `.env`**
   - Open Command Prompt or PowerShell inside the project folder and run:
     - **Command Prompt:**
       ```cmd
       copy .env.example .env
       ```
     - **PowerShell:**
       ```powershell
       Copy-Item .env.example .env
       ```

3. **Add your API keys**
   - Open `.env` in Notepad or VS Code and paste your keys (no quotes needed):
     ```env
     GEMINI_API_KEY=your_gemini_api_key_here
     SARVAM_API_KEY=your_sarvam_api_key_here
     PORT=3000
     ```
   - Where to get each key:
     - `GEMINI_API_KEY`: [https://aistudio.google.com/apikey](https://aistudio.google.com/apikey) (required for OCR fallback, simplified notes, mind maps, quizzes, and tutor explanations).
     - `SARVAM_API_KEY`: [https://dashboard.sarvam.ai/](https://dashboard.sarvam.ai/) (required for Tamil, Malayalam, and Hindi translation, speech-to-text, and audio narration; docs at [https://docs.sarvam.ai/](https://docs.sarvam.ai/)).
   - Save the file and keep it named **`.env`** (never share or commit it — `.gitignore` excludes it automatically).

4. **Install dependencies**
   ```cmd
   npm install
   ```

5. **Start the app**
   ```cmd
   npm run dev
   ```
   You should see:
   ```text
   LearnLens server listening on http://localhost:3000
   ```

6. **Open the app**
   - Open [http://localhost:3000](http://localhost:3000) in Chrome or Edge.

### Optional Production Build

```cmd
npm run lint
npm run build
set NODE_ENV=production&& npm start
```
(In PowerShell: `$env:NODE_ENV="production"; npm start`.)

## Troubleshooting

- **Port 3000 is already in use**
  - Close any other terminal running LearnLens, or change `PORT=3001` in `.env` and restart `npm run dev` (then open `http://localhost:3001`).
  - To find and stop the process using port 3000 in Command Prompt:
    ```cmd
    netstat -ano | findstr :3000
    taskkill /PID <PID_NUMBER> /F
    ```
- **Missing API key warning (`Add your GEMINI_API_KEY to .env, then restart`)**
  - Check that `.env` exists in the project root folder (the same folder as `package.json`).
  - Windows Explorer hides file extensions by default — make sure the file is not accidentally named `.env.txt`.
  - Paste your key after the `=` sign, save `.env`, stop the server (`Ctrl+C`), and run `npm run dev` again.
- **Microphone permission denied**
  - Voice search and Blind mode mic commands require browser microphone permission (supported on `http://localhost:3000` in Chrome and Edge).
  - Click the lock or tune icon next to the address bar → **Site settings** → set **Microphone** to **Allow**, then reload.
  - Also check **Windows Settings → Privacy & security → Microphone** and ensure **Let desktop apps access your microphone** (and your browser) is turned on.
- **Tamil, Malayalam, or Hindi PDF shows missing letters or boxes**
  - Bundled Noto Sans fonts live in `public/fonts/` (`NotoSans-*.ttf`, `NotoSansTamil-*.ttf`, `NotoSansMalayalam-*.ttf`, `NotoSansDevanagari-*.ttf`). Keep this folder intact and do not delete or move it.
  - If you downloaded only part of the project, restore `public/fonts/` and restart `npm run dev`.
  - You can also use **Accessible HTML** right next to PDF export as a fallback.

## Tech Stack

- **Frontend:** React 19, Vite, Tailwind CSS v4, React Flow (`@xyflow/react`), Lucide icons, bundled Noto Sans Tamil, Malayalam & Devanagari fonts
- **Backend:** Node.js + Express (`server.ts`), `dotenv`, `multer`, `pdfjs-dist`, `pdf-lib`, `express-rate-limit`
- **AI & Language Services (server-side only):**
  - `@google/genai` for OCR fallback, simplified notes, verified quiz questions, tutor explanations, and concept mind maps
  - Sarvam AI REST API (`server/sarvam.js`) for Tamil (`ta-IN`), Malayalam (`ml-IN`), and Hindi (`hi-IN`) translation and text-to-speech

## Folder Structure

```text
├── client/          # React frontend (Notes, Translate, Listen, Mind map, Quiz, Tutor, Cards)
├── public/fonts/    # Bundled Noto Sans fonts for English, Tamil, Malayalam, and Hindi PDF export
├── server/          # Express routes, Sarvam integration, glossaries (ta/ml/hi), Gemini helpers
├── shared/          # Shared text quality, glossary CSV export, and math display helpers
├── server.ts        # Express server entry point (loads .env via dotenv, port 3000)
├── .env.example     # Template for local environment variables
├── .gitignore       # Excludes node_modules and .env files
└── package.json
```

> API keys are loaded strictly on the server from `.env` and never appear in source code or browser bundles.
