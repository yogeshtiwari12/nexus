async function testGuestQuery() {
  console.log("=== Logging in as admin@test.com and querying /api/chat ===");
  try {
    const loginRes = await fetch("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "admin@test.com" }),
    });
    const cookieHeader = (loginRes.headers.get("set-cookie") || "").split(";")[0];

    const res = await fetch("http://localhost:3000/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieHeader },
      body: JSON.stringify({
        prompt: "Show all registered hotel guests",
        history: [],
      }),
    });

    const data = await res.json();
    console.log("Chat HTTP Status:", res.status);
    console.log("Selected Tool:", data.selectedTool);
    console.log("Model Used:", data.modelUsed);
    console.log("AI Reply:", data.reply);
    console.log("MCP Response Users Count:", data.mcpResponse?.users?.length);
  } catch (err) {
    console.error("Error:", err);
  }
}

testGuestQuery();
