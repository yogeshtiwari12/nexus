import { z } from "zod";
import { prisma } from "../db";
import { AuthContext, checkPermission } from "../auth";
import { BookingStatus, PaymentStatus, Role, RoomStatus } from "@prisma/client";
import { buildToolResult, cleanOptionalString, isValidEmail, isValidIsoDate } from "./response";

export const manageBookingSchema = z.object({
  action: z
    .enum(["CREATE", "UPDATE_STATUS", "MODIFY_STAY", "CANCEL"])
    .describe("CREATE, UPDATE_STATUS, MODIFY_STAY, or CANCEL"),
  bookingCode: z.string().nullish().describe("Booking code e.g. B001"),
  guestName: z.string().nullish().describe("Guest full name"),
  guestEmail: z.string().nullish().describe("Guest email"),
  guestPhone: z.string().nullish().describe("Guest phone"),
  roomNumber: z.string().nullish().describe("Room number"),
  checkInDate: z.string().nullish().describe("YYYY-MM-DD"),
  checkOutDate: z.string().nullish().describe("YYYY-MM-DD"),
  guestsCount: z.number().int().positive().nullish().default(1).describe("Guests count"),
  newStatus: z.enum(["CONFIRMED", "CHECKED_IN", "CHECKED_OUT", "CANCELLED"]).nullish().describe("New status"),
  paymentStatus: z.enum(["PENDING", "PAID", "REFUNDED"]).nullish().describe("Payment status"),
});

export type ManageBookingInput = z.infer<typeof manageBookingSchema>;

export async function handleManageBooking(input: ManageBookingInput, auth: AuthContext) {
  try {
    const perm = checkPermission(auth, [Role.ADMIN, Role.SUPER_ADMIN]);
    if (!perm.allowed) {
      return buildToolResult(
        {
          success: false,
          errorCode: "FORBIDDEN",
          message: perm.reason,
        },
        true
      );
    }

    if (input.action === "CREATE") {
      const cleanEmail = cleanOptionalString(input.guestEmail);
      const cleanIn = cleanOptionalString(input.checkInDate);
      const cleanOut = cleanOptionalString(input.checkOutDate);
      if (!cleanOptionalString(input.guestName) || !cleanEmail || !cleanOptionalString(input.roomNumber) || !cleanIn || !cleanOut) {
        return buildToolResult(
          {
            success: false,
            errorCode: "VALIDATION_ERROR",
            message: "CREATE requires guestName, guestEmail, roomNumber, checkInDate, and checkOutDate.",
          },
          true
        );
      }
      if (!isValidEmail(cleanEmail)) {
        return buildToolResult(
          { success: false, errorCode: "VALIDATION_ERROR", message: "guestEmail must be a valid email." },
          true
        );
      }
      if (!isValidIsoDate(cleanIn) || !isValidIsoDate(cleanOut)) {
        return buildToolResult(
          { success: false, errorCode: "VALIDATION_ERROR", message: "Dates must be YYYY-MM-DD." },
          true
        );
      }

      const inDate = new Date(cleanIn);
      const outDate = new Date(cleanOut);

      if (outDate <= inDate) {
        return buildToolResult(
          {
            success: false,
            errorCode: "INVALID_DATES",
            message: "Check-out date must be after check-in date.",
          },
          true
        );
      }

      const txResult = await prisma.$transaction(async (tx) => {
        const room = await tx.room.findUnique({
          where: { roomNumber: input.roomNumber!.trim() },
        });

        if (!room) {
          return {
            error: {
              success: false as const,
              errorCode: "ROOM_NOT_FOUND",
              message: `Room '${input.roomNumber}' does not exist in the hotel catalog.`,
            },
          };
        }

        const conflict = await tx.booking.findFirst({
          where: {
            roomId: room.id,
            status: { in: [BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN] },
            AND: [
              { checkInDate: { lt: outDate } },
              { checkOutDate: { gt: inDate } },
            ],
          },
          include: { guest: { select: { name: true } } },
        });

        if (conflict) {
          return {
            error: {
              success: false as const,
              errorCode: "ROOM_ALREADY_BOOKED",
              message: `Room '${input.roomNumber}' is already reserved by ${conflict.guest.name} from ${conflict.checkInDate.toISOString().split("T")[0]} to ${conflict.checkOutDate.toISOString().split("T")[0]} (Booking Code: ${conflict.bookingCode}). Please choose another room or different dates.`,
            },
          };
        }

        const nights = Math.max(
          1,
          Math.round((outDate.getTime() - inDate.getTime()) / (1000 * 60 * 60 * 24))
        );
        const totalAmount = Number(room.pricePerNight) * nights;

        const guest = await tx.user.upsert({
          where: { email: input.guestEmail! },
          update: {
            name: input.guestName!,
            ...(input.guestPhone !== undefined ? { phone: input.guestPhone } : {}),
          },
          create: {
            email: input.guestEmail!,
            name: input.guestName!,
            phone: input.guestPhone,
            role: Role.GUEST,
          },
        });

        const allBookings = await tx.booking.findMany({ select: { bookingCode: true } });
        let maxCodeNum = 0;
        for (const b of allBookings) {
          const m = b.bookingCode.match(/^B(\d+)$/i);
          if (m) {
            const n = parseInt(m[1], 10);
            if (n > maxCodeNum) maxCodeNum = n;
          }
        }
        const code = `B${String(maxCodeNum + 1).padStart(3, "0")}`;

        const created = await tx.booking.create({
          data: {
            bookingCode: code,
            guestId: guest.id,
            roomId: room.id,
            checkInDate: inDate,
            checkOutDate: outDate,
            guestsCount: input.guestsCount || 1,
            status: BookingStatus.CONFIRMED,
            paymentStatus: input.paymentStatus || PaymentStatus.PENDING,
            totalAmount,
          },
          include: { guest: true, room: true },
        });

        return { created, guest, nights, totalAmount };
      });

      if ("error" in txResult && txResult.error) {
        return buildToolResult(txResult.error, true);
      }

      const { created, guest, nights, totalAmount } = txResult;
      return buildToolResult({
        success: true,
        message: `Booking successfully created for ${guest.name}.`,
        booking: {
          bookingCode: created.bookingCode,
          guest: created.guest.name,
          roomNumber: created.room.roomNumber,
          checkInDate: input.checkInDate,
          checkOutDate: input.checkOutDate,
          nights,
          totalAmount: `₹${totalAmount}`,
          paymentStatus: created.paymentStatus,
          status: created.status,
        },
      });
    }

    if (input.action === "MODIFY_STAY") {
      if (!input.bookingCode) {
        return buildToolResult(
          {
            success: false,
            errorCode: "VALIDATION_ERROR",
            message: "bookingCode is required for MODIFY_STAY.",
          },
          true
        );
      }

      if (!input.roomNumber && !input.checkInDate && !input.checkOutDate) {
        return buildToolResult(
          {
            success: false,
            errorCode: "VALIDATION_ERROR",
            message: "Provide at least one of roomNumber, checkInDate, or checkOutDate to modify the stay.",
          },
          true
        );
      }

      const normCode = input.bookingCode.trim().toUpperCase();

      const txResult = await prisma.$transaction(async (tx) => {
        const existing = await tx.booking.findUnique({
          where: { bookingCode: normCode },
          include: { room: true, guest: true },
        });

        if (!existing) {
          return {
            error: {
              success: false as const,
              errorCode: "BOOKING_NOT_FOUND",
              message: `Booking '${normCode}' does not exist.`,
            },
          };
        }

        const targetRoom = input.roomNumber
          ? await tx.room.findUnique({ where: { roomNumber: input.roomNumber.trim() } })
          : existing.room;

        if (!targetRoom) {
          return {
            error: {
              success: false as const,
              errorCode: "ROOM_NOT_FOUND",
              message: `Room '${input.roomNumber}' does not exist.`,
            },
          };
        }

        const nextIn = input.checkInDate ? new Date(input.checkInDate) : existing.checkInDate;
        const nextOut = input.checkOutDate ? new Date(input.checkOutDate) : existing.checkOutDate;

        if (nextOut <= nextIn) {
          return {
            error: {
              success: false as const,
              errorCode: "INVALID_DATES",
              message: "Check-out date must be after check-in date.",
            },
          };
        }

        const conflict = await tx.booking.findFirst({
          where: {
            id: { not: existing.id },
            roomId: targetRoom.id,
            status: { in: [BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN] },
            AND: [
              { checkInDate: { lt: nextOut } },
              { checkOutDate: { gt: nextIn } },
            ],
          },
          include: { guest: { select: { name: true } } },
        });

        if (conflict) {
          return {
            error: {
              success: false as const,
              errorCode: "ROOM_ALREADY_BOOKED",
              message: `Room '${targetRoom.roomNumber}' conflicts with booking ${conflict.bookingCode} (${conflict.guest.name}) for the selected dates.`,
            },
          };
        }

        const nights = Math.max(
          1,
          Math.round((nextOut.getTime() - nextIn.getTime()) / (1000 * 60 * 60 * 24))
        );
        const totalAmount = Number(targetRoom.pricePerNight) * nights;

        const updated = await tx.booking.update({
          where: { id: existing.id },
          data: {
            roomId: targetRoom.id,
            checkInDate: nextIn,
            checkOutDate: nextOut,
            totalAmount,
          },
          include: { guest: true, room: true },
        });

        // If moving rooms mid-stay while CHECKED_IN, sync old & new room status
        if (existing.status === BookingStatus.CHECKED_IN && existing.roomId !== targetRoom.id) {
          await tx.room.update({
            where: { id: existing.roomId },
            data: { status: RoomStatus.CLEANING },
          });
          await tx.room.update({
            where: { id: targetRoom.id },
            data: { status: RoomStatus.OCCUPIED },
          });
        }

        return { updated, nights, totalAmount };
      });

      if ("error" in txResult && txResult.error) {
        return buildToolResult(txResult.error, true);
      }

      const { updated, nights, totalAmount } = txResult;
      return buildToolResult({
        success: true,
        message: `Stay for booking ${updated.bookingCode} updated (Room ${updated.room.roomNumber}, ${nights} nights, ₹${totalAmount}).`,
        booking: {
          bookingCode: updated.bookingCode,
          guest: updated.guest.name,
          roomNumber: updated.room.roomNumber,
          checkInDate: updated.checkInDate.toISOString().split("T")[0],
          checkOutDate: updated.checkOutDate.toISOString().split("T")[0],
          nights,
          totalAmount: `₹${totalAmount}`,
          status: updated.status,
          paymentStatus: updated.paymentStatus,
        },
      });
    }

    if (input.action === "UPDATE_STATUS") {
      if (!input.bookingCode) {
        return buildToolResult(
          {
            success: false,
            errorCode: "VALIDATION_ERROR",
            message: "bookingCode is required for UPDATE_STATUS.",
          },
          true
        );
      }

      const normCode = input.bookingCode.trim().toUpperCase();

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.booking.findUnique({
          where: { bookingCode: normCode },
        });
        if (!existing) return null;

        const updateData: Record<string, unknown> = {};
        if (input.newStatus) updateData.status = input.newStatus;
        if (input.paymentStatus) updateData.paymentStatus = input.paymentStatus;

        const nextBooking = await tx.booking.update({
          where: { bookingCode: normCode },
          data: updateData,
          include: { room: true },
        });

        if (input.newStatus === "CHECKED_IN") {
          await tx.room.update({
            where: { id: nextBooking.roomId },
            data: { status: RoomStatus.OCCUPIED },
          });
        } else if (input.newStatus === "CHECKED_OUT") {
          await tx.room.update({
            where: { id: nextBooking.roomId },
            data: { status: RoomStatus.CLEANING },
          });
        }

        return nextBooking;
      });

      if (!updated) {
        return buildToolResult(
          {
            success: false,
            errorCode: "BOOKING_NOT_FOUND",
            message: `Booking with code '${normCode}' does not exist.`,
          },
          true
        );
      }

      return buildToolResult({
        success: true,
        message: `Booking ${normCode} updated successfully.`,
        booking: {
          bookingCode: updated.bookingCode,
          status: updated.status,
          paymentStatus: updated.paymentStatus,
        },
      });
    }

    if (input.action === "CANCEL") {
      if (!input.bookingCode) {
        return buildToolResult(
          {
            success: false,
            errorCode: "VALIDATION_ERROR",
            message: "bookingCode is required to CANCEL.",
          },
          true
        );
      }

      const normCode = input.bookingCode.trim().toUpperCase();

      const cancelled = await prisma.$transaction(async (tx) => {
        const existing = await tx.booking.findUnique({
          where: { bookingCode: normCode },
          include: { room: true },
        });
        if (!existing) return null;

        const updatedBooking = await tx.booking.update({
          where: { bookingCode: normCode },
          data: { status: BookingStatus.CANCELLED },
          include: { room: true },
        });

        if (
          existing.status === BookingStatus.CHECKED_IN &&
          updatedBooking.room.status === RoomStatus.OCCUPIED
        ) {
          await tx.room.update({
            where: { id: updatedBooking.roomId },
            data: { status: RoomStatus.AVAILABLE },
          });
        }

        return updatedBooking;
      });

      if (!cancelled) {
        return buildToolResult(
          {
            success: false,
            errorCode: "BOOKING_NOT_FOUND",
            message: `Booking with code '${normCode}' does not exist.`,
          },
          true
        );
      }

      return buildToolResult({
        success: true,
        message: `Booking ${normCode} marked as CANCELLED.`,
        bookingCode: cancelled.bookingCode,
        status: cancelled.status,
      });
    }

    return buildToolResult(
      {
        success: false,
        errorCode: "VALIDATION_ERROR",
        message: `Unsupported action '${input.action}'`,
      },
      true
    );
  } catch (error: any) {
    return buildToolResult(
      {
        success: false,
        errorCode: "OPERATION_FAILED",
        message: error.message || "Failed to manage booking",
      },
      true
    );
  }
}
