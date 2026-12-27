import fs from 'fs';
import path from 'path';

function getGeminiApiKey() {
  try {
    const envPath = path.resolve(process.cwd(), '.env');
    const content = fs.readFileSync(envPath, 'utf8');
    const match = content.match(/GEMINI_API_KEY=["']?([^"'\r\n]+)["']?/);
    if (match) return match[1].trim();
  } catch (e) {}
  return process.env.GEMINI_API_KEY || '';
}

async function testGemini() {
  const apiKey = getGeminiApiKey();
  console.log('Gemini API Key found:', apiKey ? `${apiKey.slice(0, 8)}...` : 'NONE');

  // 1. List available models for this key
  console.log('\n--- Fetching List of Available Models from Google API ---');
  try {
    const listRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
    const listData = await listRes.json();
    if (listData.models) {
      console.log('Available models count:', listData.models.length);
      const supported = listData.models
        .filter(m => m.supportedGenerationMethods?.includes('generateContent'))
        .map(m => m.name.replace('models/', ''));
      console.log('Models supporting generateContent:');
      console.log(supported);
    } else {
      console.log('List models response error:', listData);
    }
  } catch (err) {
    console.error('List models error:', err.message);
  }

  // 2. Test candidate models
  const candidateModels = [
    'gemini-3.8-flash',
    'gemini-3.5-flash',
    'gemini-flash-latest',
    'gemini-3.1-flash-lite',
    'gemini-3.8-flash-lite',
    'gemma-4-26b-a4b-it',
  ];

  console.log('\n--- Testing Candidate Models for Generation & Tool Calling ---');
  for (const model of candidateModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Hello, reply with 1 word: Pong' }] }]
        })
      });
      const data = await res.json();
      if (res.status === 200 && data.candidates?.[0]?.content?.parts?.[0]?.text) {
        console.log(`✅ [${model}] SUCCESS (Status 200) -> Output: "${data.candidates[0].content.parts[0].text.trim()}"`);
      } else {
        console.log(`❌ [${model}] FAILED (Status ${res.status}) -> Error:`, data.error?.message || data.error);
      }
    } catch (e) {
      console.log(`❌ [${model}] Network error: ${e.message}`);
    }
  }
}

testGemini();
