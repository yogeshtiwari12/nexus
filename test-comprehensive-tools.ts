import "dotenv/config";
import { resolveAuthContext } from "./src/auth";
import { handleListBookings } from "./src/tools/listBookings";
import { handleGetBooking } from "./src/tools/getBooking";
import { handleManageBooking } from "./src/tools/manageBooking";
import { handleManageOperation } from "./src/tools/manageOperation";
import { handleGetHotelStatus } from "./src/tools/getHotelStatus";
import { handleManageUser } from "./src/tools/manageUser";
import { handleManagePayment } from "./src/tools/managePayment";
import { handleUpdateGuestDetails } from "./src/tools/updateGuestDetails";
import { prisma } from "./src/db";

interface TestStats {
  total: number;
  passed: number;
  failed: number;
}

const stats: TestStats = { total: 0, passed: 0, failed: 0 };

function assert(condition: boolean, title: string, details?: any) {
  stats.total++;
  if (condition) {
    stats.passed++;
    console.log(`  ✅ [PASS] ${title}`);
  } else {
    stats.failed++;
    console.error(`  ❌ [FAIL] ${title}`);
    if (details) console.error("     Details:", details);
  }
}

function parseOutput(res: any): any {
  try {
    if (res?.structuredContent) {
      return { ...res.structuredContent, _isError: Boolean(res.isError) };
    }
    if (res?.content?.[0]?.text) {
      return { ...JSON.parse(res.content[0].text), _isError: Boolean(res.isError) };
    }
  } catch {}
  return res;
}

async function runAllTests() {
  console.log("\n=======================================================");
  console.log(" 🧪 HOTEL MANAGEMENT MCP - FULL TEST SUITE (POS & NEG) ");
  console.log("=======================================================\n");

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await prisma.$connect();
      await prisma.user.count();
      break;
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  const superAdmin = await resolveAuthContext({ actorEmail: "superadmin@test.com" });
  const admin = await resolveAuthContext({ actorEmail: "admin@test.com" });
  const staff1 = await resolveAuthContext({ actorEmail: "staff1@test.com" });
  const guest1 = await resolveAuthContext({ actorEmail: "user1@test.com" });
  const guest2 = await resolveAuthContext({ actorEmail: "user2@test.com" });
  const unknown = await resolveAuthContext({ actorEmail: "unknown_stranger@test.com" });
  const anonymous = await resolveAuthContext();

  // TOOL 1: list_bookings
  console.log("📋 [TOOL 1: list_bookings]");
  const t1_pos = parseOutput(await handleListBookings({}, admin));
  assert(
    t1_pos.success === true && Array.isArray(t1_pos.bookings) && t1_pos.bookings.length > 0,
    "1.1 [POS] Admin retrieves all bookings list",
    t1_pos
  );

  const t1_guest = parseOutput(await handleListBookings({}, guest1));
  assert(
    t1_guest.success === true &&
      Array.isArray(t1_guest.bookings) &&
      t1_guest.bookings.every((b: any) => b.guestEmail === "user1@test.com"),
    "1.2 [POS] Guest only receives their own bookings (RBAC isolation)",
    t1_guest
  );

  const t1_neg = parseOutput(await handleListBookings({}, unknown));
  assert(
    t1_neg.success === false && t1_neg._isError === true,
    "1.3 [NEG] Unknown unregistered email blocked with isError=true",
    t1_neg
  );

  // TOOL 2: get_booking
  console.log("\n🔍 [TOOL 2: get_booking]");
  const t2_pos = parseOutput(await handleGetBooking({ bookingCode: "B001" }, admin));
  assert(
    t2_pos.success === true && t2_pos.booking?.bookingCode === "B001",
    "2.1 [POS] Admin retrieves full details for booking B001",
    t2_pos
  );

  const t2_case = parseOutput(await handleGetBooking({ bookingCode: "b001" }, admin));
  assert(
    t2_case.success === true && t2_case.booking?.bookingCode === "B001",
    "2.2 [POS] Case-insensitive booking code resolution ('b001' -> 'B001')",
    t2_case
  );

  const t2_neg_notfound = parseOutput(await handleGetBooking({ bookingCode: "B9999" }, admin));
  assert(
    t2_neg_notfound.success === false &&
      t2_neg_notfound.errorCode === "BOOKING_NOT_FOUND" &&
      t2_neg_notfound._isError === true,
    "2.3 [NEG] Non-existent code returns BOOKING_NOT_FOUND with isError=true",
    t2_neg_notfound
  );

  const t2_neg_forbidden = parseOutput(await handleGetBooking({ bookingCode: "B001" }, guest2));
  assert(
    t2_neg_forbidden.success === false &&
      t2_neg_forbidden.errorCode === "FORBIDDEN" &&
      t2_neg_forbidden._isError === true,
    "2.4 [NEG - RBAC] Guest 2 blocked from viewing Guest 1 booking",
    t2_neg_forbidden
  );

  const t2_neg_anon = parseOutput(await handleGetBooking({ bookingCode: "B001" }, anonymous));
  assert(
    t2_neg_anon.success === false &&
      t2_neg_anon.errorCode === "FORBIDDEN" &&
      t2_neg_anon._isError === true,
    "2.5 [NEG - RBAC] Anonymous unauthenticated guest blocked from inspecting B001",
    t2_neg_anon
  );

  // TOOL 3: manage_booking
  console.log("\n🏨 [TOOL 3: manage_booking]");
  const t3_create = parseOutput(
    await handleManageBooking(
      {
        action: "CREATE",
        guestName: "Alice Wonderland",
        guestEmail: "alice@test.com",
        roomNumber: "104",
        checkInDate: "2026-12-10",
        checkOutDate: "2026-12-12",
        guestsCount: 1,
      },
      admin
    )
  );
  assert(
    t3_create.success === true && Boolean(t3_create.booking?.bookingCode),
    "3.1 [POS] Admin creates booking inside transaction on Room 104",
    t3_create
  );

  const createdCode = t3_create.booking?.bookingCode || "B004";

  const t3_neg_double = parseOutput(
    await handleManageBooking(
      {
        action: "CREATE",
        guestName: "Bob Conflict",
        guestEmail: "bob@test.com",
        roomNumber: "104",
        checkInDate: "2026-12-11",
        checkOutDate: "2026-12-15",
        guestsCount: 1,
      },
      admin
    )
  );
  assert(
    t3_neg_double.success === false &&
      t3_neg_double.errorCode === "ROOM_ALREADY_BOOKED" &&
      t3_neg_double._isError === true,
    "3.2 [NEG] Double-booking blocked with ROOM_ALREADY_BOOKED",
    t3_neg_double
  );

  const t3_neg_dates = parseOutput(
    await handleManageBooking(
      {
        action: "CREATE",
        guestName: "Invalid Date Guest",
        guestEmail: "invalid@test.com",
        roomNumber: "104",
        checkInDate: "2026-12-20",
        checkOutDate: "2026-12-15",
        guestsCount: 1,
      },
      admin
    )
  );
  assert(
    t3_neg_dates.success === false && t3_neg_dates.errorCode === "INVALID_DATES",
    "3.3 [NEG] Fails with INVALID_DATES when checkOutDate <= checkInDate",
    t3_neg_dates
  );

  const t3_neg_rbac = parseOutput(
    await handleManageBooking({ action: "CANCEL", bookingCode: createdCode, guestsCount: 1 }, guest1)
  );
  assert(
    t3_neg_rbac.success === false &&
      t3_neg_rbac.errorCode === "FORBIDDEN" &&
      t3_neg_rbac._isError === true,
    "3.4 [NEG - RBAC] Guest blocked from cancelling bookings",
    t3_neg_rbac
  );

  const t3_cancel = parseOutput(
    await handleManageBooking({ action: "CANCEL", bookingCode: createdCode, guestsCount: 1 }, admin)
  );
  assert(
    t3_cancel.success === true && t3_cancel.status === "CANCELLED",
    "3.5 [POS] Admin cancels test booking cleanly",
    t3_cancel
  );

  // TOOL 4: manage_operation
  console.log("\n🧹 [TOOL 4: manage_operation]");
  const t4_list = parseOutput(await handleManageOperation({ action: "LIST_DAILY" }, staff1));
  assert(
    t4_list.success === true && Array.isArray(t4_list.operations),
    "4.1 [POS] Staff retrieves daily operations roster",
    t4_list
  );

  const t4_assign = parseOutput(
    await handleManageOperation(
      {
        action: "ASSIGN_TASK",
        roomNumber: "104",
        todayTask: "Inspect air conditioner filter",
        staffEmail: "staff2@test.com",
        department: "MAINTENANCE",
        priority: "HIGH",
      },
      admin
    )
  );
  assert(
    t4_assign.success === true && Boolean(t4_assign.task?.id),
    "4.2 [POS] Admin assigns maintenance task for Room 104 to staff2",
    t4_assign
  );

  if (t4_assign.task?.id) {
    const t4_update = parseOutput(
      await handleManageOperation(
        {
          action: "UPDATE_TASK",
          taskId: t4_assign.task.id,
          status: "COMPLETED",
        },
        staff1
      )
    );
    assert(
      t4_update.success === true && t4_update.task?.status === "COMPLETED",
      "4.3 [POS] Staff updates operation task via UPDATE_TASK with UUID",
      t4_update
    );
  }

  const t4_neg_staff = parseOutput(
    await handleManageOperation(
      {
        action: "ASSIGN_TASK",
        roomNumber: "104",
        todayTask: "Clean curtains",
        staffEmail: "ghost_worker@test.com",
      },
      admin
    )
  );
  assert(
    t4_neg_staff.success === false && t4_neg_staff.errorCode === "STAFF_NOT_FOUND",
    "4.4 [NEG] Assigning to non-existent staff returns STAFF_NOT_FOUND",
    t4_neg_staff
  );

  const t4_neg_rbac = parseOutput(
    await handleManageOperation(
      { action: "ASSIGN_TASK", roomNumber: "101", todayTask: "Guest assigning staff task" },
      guest1
    )
  );
  assert(
    t4_neg_rbac.success === false && t4_neg_rbac.errorCode === "FORBIDDEN",
    "4.5 [NEG - RBAC] Guest blocked from managing operations",
    t4_neg_rbac
  );

  // TOOL 5: get_hotel_status
  console.log("\n📊 [TOOL 5: get_hotel_status]");
  const t5_pos = parseOutput(await handleGetHotelStatus({}, superAdmin));
  assert(
    t5_pos.success === true && Boolean(t5_pos.summary?.occupancyRate) && Boolean(t5_pos.financialSummary),
    "5.1 [POS] SuperAdmin retrieves occupancy KPIs and revenue metrics",
    t5_pos
  );

  const t5_neg_admin = parseOutput(await handleGetHotelStatus({}, admin));
  assert(
    t5_neg_admin.success === false &&
      t5_neg_admin.errorCode === "FORBIDDEN" &&
      t5_neg_admin._isError === true,
    "5.2 [NEG - RBAC] Regular Admin blocked from SuperAdmin metrics",
    t5_neg_admin
  );

  // TOOL 6: manage_user
  console.log("\n👥 [TOOL 6: manage_user]");
  const t6_list = parseOutput(await handleManageUser({ action: "LIST_USERS" }, superAdmin));
  assert(
    t6_list.success === true && Array.isArray(t6_list.users) && t6_list.totalUsers > 0,
    "6.1 [POS] SuperAdmin lists registered users and staff roster",
    t6_list
  );

  const t6_neg_admin = parseOutput(
    await handleManageUser(
      { action: "UPDATE_USER", targetEmail: "user1@test.com", newName: "Hacked Admin Update" },
      admin
    )
  );
  assert(
    t6_neg_admin.success === false && t6_neg_admin.errorCode === "FORBIDDEN",
    "6.2 [NEG - RBAC] Regular Admin blocked from modifying user profiles",
    t6_neg_admin
  );

  // TOOL 7: manage_payment
  console.log("\n💳 [TOOL 7: manage_payment]");
  const t7_info = parseOutput(
    await handleManagePayment({ action: "GET_PAYMENT_INFO", bookingCode: "b001" }, admin)
  );
  assert(
    t7_info.success === true && t7_info.bookingCode === "B001",
    "7.1 [POS] Admin inspects payment info for B001",
    t7_info
  );

  const t7_neg_rbac = parseOutput(
    await handleManagePayment(
      { action: "UPDATE_PAYMENT_STATUS", bookingCode: "B001", newPaymentStatus: "PAID" },
      guest1
    )
  );
  assert(
    t7_neg_rbac.success === false && t7_neg_rbac.errorCode === "FORBIDDEN",
    "7.2 [NEG - RBAC] Guest blocked from modifying financial records",
    t7_neg_rbac
  );

  // TOOL 8: update_guest_details
  console.log("\n🛎️ [TOOL 8: update_guest_details]");
  const t8_self = parseOutput(
    await handleUpdateGuestDetails(
      {
        bookingCode: "B001",
        action: "UPDATE_PROFILE",
        newPhone: "+91 9888877777",
        departmentForRequest: "HOUSEKEEPING",
      },
      guest1
    )
  );
  assert(
    t8_self.success === true && t8_self.guestPhone === "+91 9888877777",
    "8.1 [POS] Guest self-service: user1 updates their own phone number",
    t8_self
  );

  const t8_neg_rbac = parseOutput(
    await handleUpdateGuestDetails(
      {
        bookingCode: "B001",
        action: "UPDATE_PROFILE",
        newName: "Hacker Guest",
        departmentForRequest: "HOUSEKEEPING",
      },
      guest2
    )
  );
  assert(
    t8_neg_rbac.success === false && t8_neg_rbac.errorCode === "FORBIDDEN",
    "8.2 [NEG - RBAC] Guest 2 blocked from modifying Guest 1 profile",
    t8_neg_rbac
  );

  const t8_neg_anon = parseOutput(
    await handleUpdateGuestDetails(
      {
        bookingCode: "B001",
        action: "UPDATE_PROFILE",
        newName: "Anonymous Hacker",
        departmentForRequest: "HOUSEKEEPING",
      },
      anonymous
    )
  );
  assert(
    t8_neg_anon.success === false && t8_neg_anon.errorCode === "FORBIDDEN",
    "8.3 [NEG - RBAC] Anonymous caller blocked from modifying guest details",
    t8_neg_anon
  );

  console.log("\n=======================================================");
  console.log(" 🏁 TEST EXECUTION SUMMARY");
  console.log("=======================================================");
  console.log(`  Total Test Cases : ${stats.total}`);
  console.log(`  Passed           : ${stats.passed}`);
  console.log(`  Failed           : ${stats.failed}`);
  console.log("=======================================================\n");

  if (stats.failed > 0) process.exit(1);
}

runAllTests()
  .catch((err) => {
    console.error("Unhandled test suite error:", err);
    process.exit(1);
  })
  .finally(() => {
    process.exit(0);
  });
