import { z } from "zod";
import { prisma } from "../db";
import { AuthContext } from "../auth";
import { BookingStatus, Role } from "@prisma/client";
import { buildToolResult, cleanOptionalString, isNewRecord, isValidEmail, isValidIsoDate } from "./response";

export const listBookingsSchema = z.object({
  status: z
    .enum(["CONFIRMED", "CHECKED_IN", "CHECKED_OUT", "CANCELLED"])
    .nullish()
    .describe("Filter status"),
  date: z.string().nullish().describe("Date YYYY-MM-DD"),
  guestEmail: z.string().nullish().describe("Guest email (staff/admin)"),
  roomNumber: z.string().nullish().describe("Room number e.g. 101"),
});

export type ListBookingsInput = z.infer<typeof listBookingsSchema>;

export async function handleListBookings(input: ListBookingsInput, auth: AuthContext) {
  try {
    const cleanDate = cleanOptionalString(input.date);
    const cleanEmail = cleanOptionalString(input.guestEmail);
    const cleanRoom = cleanOptionalString(input.roomNumber);

    if (cleanDate && !isValidIsoDate(cleanDate)) {
      return buildToolResult(
        { success: false, errorCode: "VALIDATION_ERROR", message: "date must be YYYY-MM-DD." },
        true
      );
    }
    if (cleanEmail && !isValidEmail(cleanEmail)) {
      return buildToolResult(
        { success: false, errorCode: "VALIDATION_ERROR", message: "guestEmail must be a valid email." },
        true
      );
    }

    const where: Record<string, unknown> = {};
    if (input.status) {
      where.status = input.status as BookingStatus;
    }

    if (cleanDate) {
      const targetDate = new Date(cleanDate);
      where.OR = [
        { checkInDate: { equals: targetDate } },
        {
          AND: [
            { checkInDate: { lte: targetDate } },
            { checkOutDate: { gte: targetDate } },
          ],
        },
      ];
    }

    if (cleanRoom) {
      where.room = { roomNumber: cleanRoom };
    }

    if (auth.role === Role.GUEST) {
      if (!auth.userId) {
        return buildToolResult(
          {
            success: false,
            errorCode: "FORBIDDEN",
            message: "Authentication required: unregistered guests cannot list bookings.",
          },
          true
        );
      }
      where.guestId = auth.userId;
    } else if (cleanEmail) {
      where.guest = { email: cleanEmail.toLowerCase() };
    }

    const bookings = await prisma.booking.findMany({
      where,
      include: {
        guest: { select: { id: true, name: true, email: true, phone: true } },
        room: { select: { roomNumber: true, type: true, floor: true, pricePerNight: true } },
      },
      orderBy: { checkInDate: "asc" },
      take: 50,
    });

    const formatted = bookings.map((b) => ({
      bookingCode: b.bookingCode,
      guest: b.guest.name,
      guestEmail: b.guest.email,
      roomNumber: b.room.roomNumber,
      roomType: b.room.type,
      checkIn: b.checkInDate.toISOString().split("T")[0],
      checkOut: b.checkOutDate.toISOString().split("T")[0],
      guestsCount: b.guestsCount,
      status: b.status,
      payment: b.paymentStatus,
      amount: `₹${b.totalAmount.toString()}`,
      createdAt: b.createdAt.toISOString(),
      isNew: isNewRecord(b.createdAt, 5),
    }));

    return buildToolResult({
      success: true,
      totalFound: formatted.length,
      bookings: formatted,
    });
  } catch (error: any) {
    return buildToolResult(
      {
        success: false,
        errorCode: "DATABASE_ERROR",
        message: error.message || "Failed to retrieve bookings",
      },
      true
    );
  }
}
