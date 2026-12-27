import "dotenv/config";
import { prisma } from "../src/db";

const EXISTING_TOOLS = [
  { command: "/allrooms", mcpTool: "manage_room" },
  { command: "/availablerooms", mcpTool: "manage_room" },
  { command: "/managerooms", mcpTool: "manage_room" },
  { command: "/allbookings", mcpTool: "list_bookings" },
  { command: "/getbooking", mcpTool: "get_booking" },
  { command: "/managebooking", mcpTool: "manage_booking" },
  { command: "/invoice", mcpTool: "get_booking_invoice" },
  { command: "/payments", mcpTool: "manage_payment" },
  { command: "/operations", mcpTool: "manage_operation" },
  { command: "/manageops", mcpTool: "manage_operation" },
  { command: "/allguests", mcpTool: "list_guests" },
  { command: "/guestdetails", mcpTool: "update_guest_details" },
  { command: "/users", mcpTool: "manage_user" },
  { command: "/manageusers", mcpTool: "manage_user" },
];

// Tools added today — kept with today's addedAt so they display the NEW label for 5 days from DB
const NEWLY_ADDED_TODAY_TOOLS = [
  { command: "/staff", mcpTool: "list_staff" },
  { command: "/dashboard", mcpTool: "multi_tool" },
];

async function main() {
  const now = new Date();
  const olderDate = new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000);

  for (const t of EXISTING_TOOLS) {
    await prisma.toolMetadata.upsert({
      where: { command: t.command },
      update: { mcpTool: t.mcpTool, addedAt: olderDate },
      create: { command: t.command, mcpTool: t.mcpTool, addedAt: olderDate },
    });
  }

  for (const t of NEWLY_ADDED_TODAY_TOOLS) {
    await prisma.toolMetadata.upsert({
      where: { command: t.command },
      update: { mcpTool: t.mcpTool, addedAt: now },
      create: { command: t.command, mcpTool: t.mcpTool, addedAt: now },
    });
  }

  await prisma.toolMetadata.deleteMany({
    where: { command: "/hotelstatus" },
  });

  const all = await prisma.toolMetadata.findMany({ orderBy: { addedAt: "desc" } });
  console.log(`Synced ${all.length} tools in DB. Marked NEW today:`, NEWLY_ADDED_TODAY_TOOLS.map((x) => x.command).join(", "));
}

main()
  .catch((err) => {
    console.error("Failed to sync tool metadata:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
