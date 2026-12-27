import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db";
import { AuthContext, checkPermission } from "../auth";
import { listBookingsSchema, handleListBookings } from "../tools/listBookings";
import { getBookingSchema, handleGetBooking } from "../tools/getBooking";
import { manageBookingSchema, handleManageBooking } from "../tools/manageBooking";
import { manageOperationSchema, handleManageOperation } from "../tools/manageOperation";
import { getHotelStatusSchema, handleGetHotelStatus } from "../tools/getHotelStatus";
import { manageUserSchema, handleManageUser } from "../tools/manageUser";
import { managePaymentSchema, handleManagePayment } from "../tools/managePayment";
import { updateGuestDetailsSchema, handleUpdateGuestDetails } from "../tools/updateGuestDetails";
import { manageRoomSchema, handleManageRoom } from "../tools/manageRoom";
import { getBookingInvoiceSchema, handleGetBookingInvoice } from "../tools/getBookingInvoice";
import { listGuestsSchema, handleListGuests } from "../tools/listGuests";
import { listStaffSchema, handleListStaff } from "../tools/listStaff";

/**
 * Creates an authenticated McpServer instance bound to a verified transport/session AuthContext.
 * Shared across stdio (`src/mcp/index.ts`), Streamable HTTP (`/api/mcp`), and server-side MCP Clients (`/api/chat`).
 */
export function createHotelMcpServer(auth: AuthContext): McpServer {
  const server = new McpServer({
    name: "nexus-hotel-mcp",
    version: "2.0.0",
  });

  // =============================================================
  // 1. MCP TOOLS (Native Zod schemas + transport-injected AuthContext)
  // =============================================================

  server.registerTool(
    "list_bookings",
    {
      title: "List Bookings",
      description:
        "Search and retrieve hotel bookings. Supports filtering by date (YYYY-MM-DD) and status (CONFIRMED, CHECKED_IN, CHECKED_OUT, CANCELLED). Guests only see their own bookings.",
      inputSchema: listBookingsSchema,
    },
    async (args) => handleListBookings(args, auth)
  );

  server.registerTool(
    "get_booking",
    {
      title: "Get Booking Details",
      description:
        "Fetch full details for a specific booking code (e.g. 'B001'), including guest information, room specs, payment status, and active operations.",
      inputSchema: getBookingSchema,
    },
    async (args) => handleGetBooking(args, auth)
  );

  server.registerTool(
    "manage_booking",
    {
      title: "Manage Booking",
      description:
        "Create, update status, or cancel guest bookings with double-booking prevention and safe code assignment. Restricted to ADMIN/SUPER_ADMIN roles.",
      inputSchema: manageBookingSchema,
    },
    async (args) => handleManageBooking(args, auth)
  );

  server.registerTool(
    "manage_operation",
    {
      title: "Manage Hotel Operations",
      description:
        "Manage daily & historical hotel operations (Housekeeping, Maintenance, Front Desk). Actions: 'LIST_DAILY', 'ALL' (all operations till date with details & status), 'ASSIGN_TASK', 'UPDATE_TASK', or 'DELETE_TASK'.",
      inputSchema: manageOperationSchema,
    },
    async (args) => handleManageOperation(args, auth)
  );

  server.registerTool(
    "get_hotel_status",
    {
      title: "Get Hotel Status & Financials",
      description:
        "Executive analytics & financial metrics of the hotel (occupancy rate, room statuses, collected vs pending revenue). STRICTLY RESTRICTED TO SUPER_ADMIN.",
      inputSchema: getHotelStatusSchema,
    },
    async (args) => handleGetHotelStatus(args, auth)
  );

  server.registerTool(
    "manage_user",
    {
      title: "Manage Users & Roles",
      description:
        "List registered hotel users, create or update user profiles/roles/departments, or delete a user by email or phone number (CREATE_USER/UPDATE_USER/DELETE_USER strictly restricted to SUPER_ADMIN).",
      inputSchema: manageUserSchema,
    },
    async (args) => handleManageUser(args, auth)
  );

  server.registerTool(
    "manage_payment",
    {
      title: "Manage Payments",
      description:
        "Record payments, issue refunds, or inspect financial status for a booking code without corrupting original totals. Restricted to ADMIN/SUPER_ADMIN.",
      inputSchema: managePaymentSchema,
    },
    async (args) => handleManagePayment(args, auth)
  );

  server.registerTool(
    "update_guest_details",
    {
      title: "Update Guest Details & Special Requests",
      description:
        "Update guest contact details, room occupancy count, or create high-priority staff service requests for stays.",
      inputSchema: updateGuestDetailsSchema,
    },
    async (args) => handleUpdateGuestDetails(args, auth)
  );

  server.registerTool(
    "manage_room",
    {
      title: "Manage Hotel Rooms & Availability",
      description:
        "List rooms, check free rooms for check-in/check-out date ranges (CHECK_AVAILABILITY), create new rooms, or update room price/type/status.",
      inputSchema: manageRoomSchema,
    },
    async (args) => handleManageRoom(args, auth)
  );

  server.registerTool(
    "get_booking_invoice",
    {
      title: "Generate Booking Invoice",
      description:
        "Generate a structured checkout bill/folio showing nights, per-night rate, total amount, payment status, and remaining balance due for a booking code.",
      inputSchema: getBookingInvoiceSchema,
    },
    async (args) => handleGetBookingInvoice(args, auth)
  );

  server.registerTool(
    "list_guests",
    {
      title: "List All Guests & Stay Details",
      description:
        "Retrieve all registered hotel guests with contact info, address, ID proof, VIP tier, preferences, bookings, and payment totals. Restricted to STAFF/ADMIN/SUPER_ADMIN.",
      inputSchema: listGuestsSchema,
    },
    async (args) => handleListGuests(args, auth)
  );

  server.registerTool(
    "list_staff",
    {
      title: "List Staff & Operations Load",
      description:
        "Retrieve full staff/admin roster with departments, contact/location info, and assigned task metrics. STRICTLY RESTRICTED TO SUPER_ADMIN.",
      inputSchema: listStaffSchema,
    },
    async (args) => handleListStaff(args, auth)
  );

  // =============================================================
  // 2. MCP RESOURCES (Live Read-Only JSON Context with RBAC)
  // =============================================================

  server.registerResource(
    "Hotel Rooms & Occupancy Directory",
    "hotel://rooms/status",
    {
      description:
        "Live real-time status of all hotel rooms (availability, floor, room type, pricing)",
      mimeType: "application/json",
    },
    async (uri) => {
      const rooms = await prisma.room.findMany({
        orderBy: { roomNumber: "asc" },
        select: {
          id: true,
          roomNumber: true,
          type: true,
          status: true,
          pricePerNight: true,
          floor: true,
        },
      });
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(
              rooms.map((r) => ({
                ...r,
                pricePerNight: Number(r.pricePerNight),
              })),
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerResource(
    "Hotel Executive Analytics Summary",
    "hotel://analytics/summary",
    {
      description:
        "High-level summary of total rooms, occupancy rate, today's check-ins/outs, and room breakdown (SUPER_ADMIN only)",
      mimeType: "application/json",
    },
    async (uri) => {
      const perm = checkPermission(auth, [Role.SUPER_ADMIN]);
      if (!perm.allowed) {
        throw new Error(perm.reason || "FORBIDDEN: Only SUPER_ADMIN can read analytics summary.");
      }

      const totalRooms = await prisma.room.count();
      const rooms = await prisma.room.findMany({ select: { status: true } });
      const occupied = rooms.filter((r) => r.status === "OCCUPIED").length;
      const available = rooms.filter((r) => r.status === "AVAILABLE").length;
      const cleaning = rooms.filter((r) => r.status === "CLEANING").length;
      const maintenance = rooms.filter((r) => r.status === "MAINTENANCE").length;

      const todayStr = new Date().toISOString().split("T")[0];
      const todayDate = new Date(todayStr);

      const [checkIns, checkOuts] = await Promise.all([
        prisma.booking.count({
          where: {
            checkInDate: { equals: todayDate },
            status: { in: ["CONFIRMED", "CHECKED_IN"] },
          },
        }),
        prisma.booking.count({
          where: { checkOutDate: { equals: todayDate } },
        }),
      ]);

      const summary = {
        timestamp: new Date().toISOString(),
        totalRooms,
        occupancyRate: totalRooms > 0 ? ((occupied / totalRooms) * 100).toFixed(1) + "%" : "0%",
        roomCounts: { occupied, available, cleaning, maintenance },
        todayActivity: { expectedCheckIns: checkIns, expectedCheckOuts: checkOuts },
      };

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(summary, null, 2),
          },
        ],
      };
    }
  );

  server.registerResource(
    "Today's Department Operations Roster",
    "hotel://operations/today",
    {
      description:
        "Active daily tasks, priorities, assigned staff, and blockers across Housekeeping, Maintenance, and Front Desk (STAFF/ADMIN/SUPER_ADMIN only)",
      mimeType: "application/json",
    },
    async (uri) => {
      const perm = checkPermission(auth, [Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF]);
      if (!perm.allowed) {
        throw new Error(perm.reason || "FORBIDDEN: Staff authentication required for operations roster.");
      }

      const todayStr = new Date().toISOString().split("T")[0];
      const todayDate = new Date(todayStr);

      const tasks = await prisma.operationTask.findMany({
        where: { date: todayDate },
        include: { room: true, assignedStaff: true },
        orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
      });

      const formatted = tasks.map((t) => ({
        id: t.id,
        roomNumber: t.room.roomNumber,
        department: t.department,
        assignedStaff: t.assignedStaff?.name || null,
        yesterdayUpdate: t.yesterdayUpdate || null,
        todayTask: t.todayTask,
        status: t.status,
        priority: t.priority,
        blocker: t.issueBlocker || null,
        nextAction: t.nextAction || null,
      }));

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(
              { date: todayStr, totalTasks: formatted.length, tasks: formatted },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // =============================================================
  // 3. MCP PROMPTS (Reusable Workflow Templates)
  // =============================================================

  server.registerPrompt(
    "daily_morning_briefing",
    {
      title: "Executive Morning Hotel Briefing",
      description:
        "Generate an executive morning briefing for the hotel manager summarizing expected check-ins, VIP guests, pending housekeeping/maintenance tasks, and revenue status.",
    },
    async () => ({
      description: "Executive Morning Hotel Briefing",
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: "Please generate the Hotel Executive Morning Briefing for today. First call `get_hotel_status` to inspect current occupancy and finances, then call `list_bookings` for today's check-ins, and call `manage_operation` with action 'LIST_DAILY' to summarize any maintenance blockers.",
          },
        },
      ],
    })
  );

  server.registerPrompt(
    "guest_checkout_inspection",
    {
      title: "Checkout Room Inspection",
      description:
        "Generate a checkout and room inspection task list for housekeeping when a guest vacates.",
      argsSchema: {
        roomNumber: z.string().describe("The room number being vacated, e.g. '101'"),
      },
    },
    async ({ roomNumber }) => {
      const room = roomNumber || null;
      return {
        description: room ? `Checkout Inspection for Room ${room}` : "Checkout Inspection",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: room
                ? `Room ${room} is scheduled for checkout. Please check its booking details via \`get_booking\`, inspect active operations for Room ${room}, and create an urgent Housekeeping cleaning task using \`manage_operation\` to make the room available for incoming guests.`
                : "A room is scheduled for checkout. Please ask for the roomNumber, check its booking details via `get_booking`, inspect active operations, and create an urgent Housekeeping cleaning task using `manage_operation`.",
            },
          },
        ],
      };
    }
  );

  return server;
}
