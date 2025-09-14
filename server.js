import express from "express";
import cors from "cors";
import bodyParser from "body-parser";
import dotenv from "dotenv";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { create, all } from "mathjs";
import { spawn } from "child_process";
import OpenAI from "openai";
import multer from "multer";
import sharp from "sharp";
import { createWorker } from "tesseract.js";
import moment from "moment-timezone";
import fetch from "node-fetch";   // ⬅️ Added for API calls

dotenv.config();
const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(bodyParser.json());
app.use(express.static("public"));

// ---------------- PDF Parse Wrapper ----------------
let pdfParse;
try {
  const pdfParseModule = await import("pdf-parse");
  pdfParse = pdfParseModule.default;
} catch (error) {
  pdfParse = () =>
    Promise.reject(new Error("PDF parsing not available"));
}

// ---------------- Gemini Setup ----------------
const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey || apiKey === "your_gemini_api_key_here") {
  console.log("⚠️ Warning: GEMINI_API_KEY not configured. Please add your API key to .env file");
} else {
  console.log("✅ Gemini API key configured");
}

let genAI, model;
if (apiKey && apiKey !== "your_gemini_api_key_here") {
  genAI = new GoogleGenerativeAI(apiKey);
  model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });
}

// ---------------- Math Setup ----------------
const math = create(all, { number: "BigNumber", precision: 64, predictable: true });

// ---------------- Helper: Call Python SymPy ----------------
function sympy(task, query, variable = "x") {
  return new Promise((resolve) => {
    const p = spawn("python", ["math.py"]);
    const payload = JSON.stringify({ task, query, variable });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d.toString()));
    p.stderr.on("data", (d) => (err += d.toString()));
    p.on("close", () => {
      try {
        const parsed = JSON.parse(out || "{}");
        if (parsed.ok) resolve({ ok: true, ...parsed });
        else resolve({ ok: false, error: parsed.error || err });
      } catch (e) {
        resolve({ ok: false, error: e.message || err });
      }
    });
    p.stdin.write(payload);
    p.stdin.end();
  });
}

// ---------------- Detect math task type ----------------
function detectTask(q) {
  const s = q.replace(/\s+/g, "");
  if (s.includes("=")) return "solve";
  if (/differentiate|derivative|d\/dx/i.test(q)) return "differentiate";
  if (/integrate|∫/i.test(q)) return "integrate";
  if (/simplify/i.test(q)) return "simplify";
  return "auto";
}

function isLikelyMath(text) {
  return /[0-9][\+\-\*\/\^]|=|√|∫|Σ|π|sin|cos|tan|log|ln|matrix|det|integrate|differentiate|derivative/i.test(
    text
  );
}

// ---------------- Time Helpers ----------------

// ✅ First try TimeZoneDB API
async function getTimeFromAPI(place = "Europe/Dublin") {
  const apiKey = process.env.TIMEZONEDB_API_KEY;
  if (!apiKey) return null;

  // Map common names to zones
  const zones = {
    india: "Asia/Kolkata",
    ireland: "Europe/Dublin",
    "new york": "America/New_York",
    london: "Europe/London",
    tokyo: "Asia/Tokyo",
    sydney: "Australia/Sydney",
    dubai: "Asia/Dubai",
    paris: "Europe/Paris",
    berlin: "Europe/Berlin",
    moscow: "Europe/Moscow",
  };

  const zone = zones[place.toLowerCase()] || null;
  if (!zone) return null;

  const url = `http://api.timezonedb.com/v2.1/get-time-zone?key=${apiKey}&format=json&by=zone&zone=${zone}`;

  try {
    const response = await fetch(url);
    const data = await response.json();
    if (data.status === "OK") {
      return `🕒 The current time in ${place} is ${data.formatted}`;
    }
    return null;
  } catch {
    return null;
  }
}

// ✅ Fallback to moment-timezone if API fails
function getTimeByPlace(place) {
  const lower = place.toLowerCase().trim();

  const map = {
    india: "Asia/Kolkata",
    "new york": "America/New_York",
    london: "Europe/London",
    tokyo: "Asia/Tokyo",
    sydney: "Australia/Sydney",
    dubai: "Asia/Dubai",
    paris: "Europe/Paris",
    berlin: "Europe/Berlin",
    moscow: "Europe/Moscow",
  };

  if (map[lower]) {
    return moment().tz(map[lower]).format("dddd, MMMM Do YYYY, h:mm:ss A");
  }

  const zones = moment.tz.names();
  const match = zones.find(z => z.toLowerCase().includes(lower));
  if (match) {
    return moment().tz(match).format("dddd, MMMM Do YYYY, h:mm:ss A");
  }

  return null;
}

// ---------------- API Routes ----------------
app.get("/", (req, res) => {
  res.json({
    message: "🚀 Jarvis AI Server is running!",
    status: "OK",
    endpoints: {
      chat: "POST /api/chat",
      math: "POST /api/math",
      jarvis: "POST /api/jarvis",
      gpt: "POST /api/gpt",
      upload: "POST /upload",
    },
    timestamp: new Date().toISOString(),
  });
});

// Direct Gemini Chat
app.post("/api/chat", async (req, res) => {
  try {
    const userMessage = req.body.message;
    if (!userMessage) return res.status(400).json({ reply: "Message is required" });
    if (!model) {
      return res
        .status(500)
        .json({ reply: "Gemini API not configured. Please add GEMINI_API_KEY to .env file" });
    }
    const result = await model.generateContent(userMessage);
    res.json({ reply: result.response.text() });
  } catch (error) {
    console.error(error);
    res.status(500).json({ reply: "Error from Gemini AI." });
  }
});

// Math Solver API
app.post("/api/math", async (req, res) => {
  const { query = "", variable = "x" } = req.body;
  const trimmed = String(query).trim();
  if (!trimmed) return res.json({ ok: false, error: "Empty query" });

  const task = detectTask(trimmed);
  try {
    if (task === "auto") {
      const result = math.evaluate(trimmed);
      return res.json({
        ok: true,
        task,
        resultText: math.format(result, { precision: 64 }),
      });
    }
    const r = await sympy(task, trimmed, variable);
    if (r.ok)
      return res.json({
        ok: true,
        task,
        resultText: r.text,
        resultLatex: r.latex,
      });
    return res.json({ ok: false, error: r.error || "Failed to solve." });
  } catch (e) {
    return res.json({ ok: false, error: e.message });
  }
});

// Jarvis Smart Router (corrected)
app.post("/api/jarvis", async (req, res) => {
  try {
    const userMessage = req.body.message;
    if (!userMessage) return res.status(400).json({ reply: "Message is required" });
    if (!model) {
      return res
        .status(500)
        .json({ reply: "Gemini API not configured. Please add GEMINI_API_KEY to .env file" });
    }

    // ✅ Real-time time queries
    if (/time/i.test(userMessage)) {
      const match = userMessage.match(/time(?: in)? ([a-z\s]+)/i);
      let place = "India";
      if (match) place = match[1].trim();

      // First try API
      const apiReply = await getTimeFromAPI(place);
      if (apiReply) {
        return res.json({ reply: apiReply, source: "realtime-api" });
      }

      // Fallback to moment-timezone
      const time = getTimeByPlace(place);
      if (time) {
        return res.json({
          reply: `🕒 The current time in ${place} is ${time}`,
          source: "realtime-fallback",
        });
      } else {
        return res.json({
          reply: `⚠️ Sorry, I couldn’t find the timezone for "${place}".`,
          source: "realtime",
        });
      }
    }

    // ➡️ Math detection (symbols / equations)
    if (isLikelyMath(userMessage)) {
      const task = detectTask(userMessage);
      const r = await sympy(task, userMessage);
      if (r.ok)
        return res.json({
          reply: `Here is the solution:\n${r.text}`,
          latex: r.latex,
          source: "math",
        });
    }

    // ➡️ Word problem detection (keywords only)
    if (/\b(train|work|speed|area|perimeter|profit|loss|age|mixture|ratio|distance|time)\b/i.test(userMessage)) {
      const extractPrompt = `Convert this word problem into math equations: "${userMessage}"`;
      const extractRes = await model.generateContent(extractPrompt);
      const mathForm = extractRes.response.text();

      const r = await sympy("auto", mathForm);
      if (r.ok)
        return res.json({
          reply: `Problem interpreted as: ${mathForm}\nSolution: ${r.text}`,
          latex: r.latex,
          source: "word-problem",
        });
      else
        return res.json({
          reply: `I tried to interpret as: ${mathForm}\nBut couldn't solve.`,
          source: "word-problem",
        });
    }

    // ➡️ Default Gemini response
    const result = await model.generateContent(userMessage);
    res.json({ reply: result.response.text(), source: "general" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ reply: "Error processing request." });
  }
});

// GPT File API
app.post("/api/gpt", async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt) return res.status(400).json({ error: "Prompt is required" });

    const openaiKey = process.env.OPENAI_API_KEY;
    if (!openaiKey || openaiKey === "your_openai_api_key_here") {
      return res.status(500).json({ error: "OpenAI API key not configured" });
    }

    const openai = new OpenAI({ apiKey: openaiKey });
    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: prompt }],
    });

    res.json({ answer: completion.choices[0].message.content });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "GPT request failed" });
  }
});

// File Upload API
const upload = multer({ storage: multer.memoryStorage() });
app.post("/upload", upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });

  try {
    let text = "";
    if (req.file.mimetype === "application/pdf") {
      try {
        const pdfData = await pdfParse(req.file.buffer);
        text = pdfData.text;
      } catch (err) {
        return res.status(500).json({ error: "PDF parsing not available" });
      }
    } else if (req.file.mimetype.startsWith("image/")) {
      const pngBuffer = await sharp(req.file.buffer)
        .resize({ width: 1600 })
        .png()
        .toBuffer();

      const worker = await createWorker();
      await worker.loadLanguage("eng");
      await worker.initialize("eng");
      const {
        data: { text: ocrText },
      } = await worker.recognize(pngBuffer);
      text = ocrText;
      await worker.terminate();
    } else {
      return res.status(400).json({ error: "Unsupported file type" });
    }

    res.json({ text });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to process file" });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Jarvis AI Server running at http://localhost:${PORT}`);
});
