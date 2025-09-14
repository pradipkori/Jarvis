import dotenv from "dotenv";
import { GoogleGenerativeAI } from "@google/generative-ai";

dotenv.config();

async function testGemini() {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    console.log("Loaded API Key:", apiKey ? apiKey.substring(0, 8) + "..." : "❌ None found");

    if (!apiKey) {
      console.error("❌ No GEMINI_API_KEY found in .env");
      return;
    }

    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

    const result = await model.generateContent("Hello Gemini, are you working?");
    console.log("✅ Gemini Response:", result.response.text());
  } catch (error) {
    console.error("❌ API Error:", error.message || error);
  }
}

testGemini();
