import "dotenv/config";
import { prisma } from "./src/db";

async function cleanup() {
  console.log("🧹 Starting test data cleanup...");

  // 1. Delete test operation tasks
  const deletedTasks = await prisma.operationTask.deleteMany({
    where: {
      OR: [
        { todayTask: { contains: "Inspect air conditioner filter" } },
        { todayTask: { contains: "Extra hypoallergenic pillows" } },
        { todayTask: { contains: "Guest Request" } },
      ],
    },
  });
  console.log(`✅ Removed ${deletedTasks.count} test operation tasks.`);

  // 2. Delete test bookings created for test guest
  const testUsers = await prisma.user.findMany({
    where: {
      email: {
        in: [
          "alice@test.com",
          "bob@test.com",
          "invalid@test.com",
          "conflict@test.com",
          "nobody@test.com",
        ],
      },
    },
    select: { id: true, email: true },
  });

  const testUserIds = testUsers.map((u) => u.id);

  const deletedBookings = await prisma.booking.deleteMany({
    where: {
      OR: [
        { guestId: { in: testUserIds } },
        { status: "CANCELLED" },
      ],
    },
  });
  console.log(`✅ Removed ${deletedBookings.count} test/cancelled bookings.`);

  // 3. Delete test users
  const deletedUsers = await prisma.user.deleteMany({
    where: {
      email: {
        in: [
          "alice@test.com",
          "bob@test.com",
          "invalid@test.com",
          "conflict@test.com",
        ],
      },
    },
  });
  console.log(`✅ Removed ${deletedUsers.count} test users.`);

  // 4. Reset user1's phone to original seed value
  await prisma.user.updateMany({
    where: { email: "user1@test.com" },
    data: {
      name: "User Guest 1",
      phone: "+91 9900000001",
    },
  });
  console.log("✅ Reset user1@test.com details back to original seed state.");

  // 5. Ensure room 104 is clean and AVAILABLE
  await prisma.room.updateMany({
    where: { roomNumber: "104" },
    data: { status: "AVAILABLE" },
  });
  console.log("✅ Room 104 status verified as AVAILABLE.");

  console.log("🎉 Database cleanup completed successfully!");
}

cleanup()
  .catch((err) => {
    console.error("Cleanup error:", err);
    process.exit(1);
  })
  .finally(() => {
    process.exit(0);
  });
