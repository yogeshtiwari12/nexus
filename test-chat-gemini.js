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

async function testGeminiDirect() {
  const apiKey = getGeminiApiKey();
  const model = "gemini-3.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  console.log(`Testing Gemini 3.5 Flash Tool Calling with ${model}...`);

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: 'Please check payment for booking B001' }] }],
      tools: [
        {
          functionDeclarations: [
            {
              name: 'manage_payment',
              description: 'Manage booking payments',
              parameters: {
                type: 'OBJECT',
                properties: {
                  action: { type: 'STRING', enum: ['GET_PAYMENT_INFO', 'UPDATE_PAYMENT_STATUS'] },
                  bookingCode: { type: 'STRING' }
                },
                required: ['action', 'bookingCode']
              }
            }
          ]
        }
      ]
    })
  });

  const data = await res.json();
  console.log('Gemini HTTP Status:', res.status);
  const part = data.candidates?.[0]?.content?.parts?.[0];
  if (part?.functionCall) {
    console.log('✅ Gemini Tool Call Returned Successfully:', part.functionCall.name, part.functionCall.args);
  } else {
    console.log('Response:', JSON.stringify(data));
  }
}

testGeminiDirect();
