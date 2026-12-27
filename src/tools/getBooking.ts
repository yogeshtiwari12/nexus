import { z } from "zod";
import { prisma } from "../db";
import { AuthContext } from "../auth";
import { Role } from "@prisma/client";
import { buildToolResult } from "./response";

export const getBookingSchema = z.object({
  bookingCode: z
    .string()
    .min(1, "bookingCode is required")
    .describe("Unique booking identifier code, e.g. 'B001'"),
});

export type GetBookingInput = z.infer<typeof getBookingSchema>;

export async function handleGetBooking(input: GetBookingInput, auth: AuthContext) {
  try {
    const normalizedBookingCode = input.bookingCode.trim().toUpperCase();

    const booking = await prisma.booking.findUnique({
      where: { bookingCode: normalizedBookingCode },
      include: {
        guest: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            city: true,
            country: true,
            vipTier: true,
            idProofType: true,
            idProofNumber: true,
          },
        },
        room: { select: { roomNumber: true, type: true, floor: true, pricePerNight: true, status: true } },
        operations: {
          select: {
            id: true,
            todayTask: true,
            status: true,
            priority: true,
            department: true,
            assignedStaff: { select: { name: true, department: true } },
          },
        },
      },
    });

    if (!booking) {
      return buildToolResult(
        {
          success: false,
          errorCode: "BOOKING_NOT_FOUND",
          message: `Booking with code '${input.bookingCode}' does not exist in the system.`,
        },
        true
      );
    }

    // Fail closed: guests must be authenticated and own the booking
    if (auth.role === Role.GUEST && (!auth.userId || booking.guestId !== auth.userId)) {
      return buildToolResult(
        {
          success: false,
          errorCode: "FORBIDDEN",
          message: `Permission denied: Guests are only permitted to view their own bookings. You cannot inspect booking '${input.bookingCode}'.`,
        },
        true
      );
    }

    return buildToolResult({
      success: true,
      booking: {
        bookingCode: booking.bookingCode,
        guest: {
          name: booking.guest.name,
          email: booking.guest.email,
          phone: booking.guest.phone,
          city: booking.guest.city,
          country: booking.guest.country,
          vipTier: booking.guest.vipTier || null,
          idProofType: booking.guest.idProofType,
          idProofNumber: booking.guest.idProofNumber,
        },
        room: {
          roomNumber: booking.room.roomNumber,
          type: booking.room.type,
          floor: booking.room.floor,
          currentRoomStatus: booking.room.status,
          pricePerNight: `₹${booking.room.pricePerNight}`,
        },
        stay: {
          checkInDate: booking.checkInDate.toISOString().split("T")[0],
          checkOutDate: booking.checkOutDate.toISOString().split("T")[0],
          guestsCount: booking.guestsCount,
        },
        status: booking.status,
        paymentStatus: booking.paymentStatus,
        totalAmount: `₹${booking.totalAmount.toString()}`,
        activeOperations: booking.operations.map((op) => ({
          task: op.todayTask,
          department: op.department,
          status: op.status,
          priority: op.priority,
          assignedTo: op.assignedStaff?.name || null,
        })),
      },
    });
  } catch (error: any) {
    return buildToolResult(
      {
        success: false,
        errorCode: "SYSTEM_ERROR",
        message: error.message || "Failed to fetch booking details",
      },
      true
    );
  }
}
