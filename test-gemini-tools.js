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

async function testGeminiTools() {
  const apiKey = getGeminiApiKey();
  const models = ['gemini-3.5-flash', 'gemini-flash-latest'];

  for (const model of models) {
    console.log(`\nTesting tool calling with ${model}...`);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Show booking details for B001' }] }],
          tools: [
            {
              functionDeclarations: [
                {
                  name: 'get_booking',
                  description: 'Inspect booking details for a booking code',
                  parameters: {
                    type: 'OBJECT',
                    properties: {
                      bookingCode: { type: 'STRING', description: 'Booking code e.g. B001' }
                    },
                    required: ['bookingCode']
                  }
                }
              ]
            }
          ]
        })
      });

      const data = await res.json();
      console.log(`${model} HTTP status:`, res.status);
      const call = data.candidates?.[0]?.content?.parts?.[0]?.functionCall;
      if (call) {
        console.log(`✅ [${model}] Tool calling SUCCESS! Function: ${call.name}, Args:`, call.args);
      } else {
        console.log(`❌ [${model}] No functionCall returned:`, JSON.stringify(data));
      }
    } catch (e) {
      console.error(`${model} error:`, e.message);
    }
  }
}

testGeminiTools();
