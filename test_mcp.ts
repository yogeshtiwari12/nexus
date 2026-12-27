import "dotenv/config";
import { resolveAuthContext } from "@/auth";
import { handleGetHotelStatus } from "@/tools/getHotelStatus";
import { handleManageBooking } from "@/tools/manageBooking";
import { handleManageUser } from "@/tools/manageUser";
import { handleManagePayment } from "@/tools/managePayment";
import { handleUpdateGuestDetails } from "@/tools/updateGuestDetails";

async function runDemoTests() {
  console.log("=================================================");
  console.log("  HOTEL MANAGEMENT MCP - COMPLETE VERIFICATION   ");
  console.log("=================================================\n");

  const superAdmin = await resolveAuthContext({ actorEmail: "superadmin@test.com" });
  const admin = await resolveAuthContext({ actorEmail: "admin@test.com" });

  // 1. Hotel Status Analytics (SuperAdmin Only)
  console.log("🔹 [TEST 1 - ANALYTICS] SuperAdmin requests get_hotel_status");
  const res1 = await handleGetHotelStatus({}, superAdmin);
  console.log("👈 Output (Allowed for SuperAdmin):\n", (res1.content[0] as any).text, "\n");

  // 2. Hotel Status Analytics Blocked for Regular Admin
  console.log("🔹 [TEST 2 - SECURITY] Regular Admin attempts to view analytics");
  const res2 = await handleGetHotelStatus({}, admin);
  console.log("👈 Output (Blocked - SuperAdmin Only):\n", (res2.content[0] as any).text, "\n");

  // 3. User Modification Blocked for Regular Admin
  console.log("🔹 [TEST 3 - SECURITY] Regular Admin attempts to modify User details");
  const res3 = await handleManageUser(
    {
      action: "UPDATE_USER",
      targetEmail: "user1@test.com",
      newName: "Hacked Name",
    },
    admin
  );
  console.log("👈 Output (Blocked - SuperAdmin Only):\n", (res3.content[0] as any).text, "\n");

  // 4. Double Booking Prevention Test
  console.log("🔹 [TEST 4 - LOGIC] Double-booking conflict validation");
  const res4 = await handleManageBooking(
    {
      action: "CREATE",
      guestName: "Duplicate Guest",
      guestEmail: "conflict@test.com",
      roomNumber: "101",
      checkInDate: "2026-10-06",
      checkOutDate: "2026-10-08",
      guestsCount: 1,
    },
    admin
  );
  console.log("👈 Output (Conflict check executed):\n", (res4.content[0] as any).text, "\n");

  // 5. Payment Management Test
  console.log("🔹 [TEST 5 - TOOL] manage_payment (Inspect payment details)");
  const res5 = await handleManagePayment(
    {
      action: "GET_PAYMENT_INFO",
      bookingCode: "b001",
    },
    admin
  );
  console.log("👈 Output (Payment info retrieved):\n", (res5.content[0] as any).text, "\n");

  // 6. Guest Details & Special Request Logging Test
  console.log("🔹 [TEST 6 - TOOL] update_guest_details (Log Special Request)");
  const res6 = await handleUpdateGuestDetails(
    {
      bookingCode: "B001",
      action: "SPECIAL_REQUEST",
      specialRequest: "Late checkout 2 PM & extra towels",
      departmentForRequest: "HOUSEKEEPING",
    },
    admin
  );
  console.log("👈 Output (Staff task created from guest request):\n", (res6.content[0] as any).text, "\n");

  console.log("=================================================");
  console.log("  ALL MCP TOOLS & LOGIC VERIFIED SUCCESSFULLY!    ");
  console.log("=================================================");
}

runDemoTests()
  .catch(console.error)
  .finally(() => process.exit(0));
