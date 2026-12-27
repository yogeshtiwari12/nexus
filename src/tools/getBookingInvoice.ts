import { z } from "zod";
import { prisma, withDbRetry } from "../db";
import { AuthContext } from "../auth";
import { PaymentStatus, Role } from "@prisma/client";
import { buildToolResult } from "./response";

export const getBookingInvoiceSchema = z.object({
  bookingCode: z
    .string()
    .min(1, "bookingCode is required")
    .describe("Booking code to generate checkout invoice/folio for, e.g. 'B001'"),
});

export type GetBookingInvoiceInput = z.infer<typeof getBookingInvoiceSchema>;

export async function handleGetBookingInvoice(
  input: GetBookingInvoiceInput,
  auth: AuthContext
) {
  try {
    // Fail closed immediately for unauthenticated GUEST sessions
    if (auth.role === Role.GUEST && !auth.userId) {
      return buildToolResult(
        {
          success: false,
          errorCode: "FORBIDDEN",
          message: "Permission denied: Authentication required to view booking invoices.",
        },
        true
      );
    }

    const normCode = input.bookingCode.trim().toUpperCase();

    const booking = await withDbRetry(() =>
      prisma.booking.findUnique({
        where: { bookingCode: normCode },
        include: {
          guest: { select: { id: true, name: true, email: true, phone: true } },
          room: { select: { roomNumber: true, type: true, floor: true, pricePerNight: true } },
        },
      })
    );

    if (!booking) {
      return buildToolResult(
        {
          success: false,
          errorCode: "BOOKING_NOT_FOUND",
          message: `Booking '${normCode}' not found.`,
        },
        true
      );
    }

    // Fail closed: guests can only read their own booking invoice
    if (auth.role === Role.GUEST && booking.guestId !== auth.userId) {
      return buildToolResult(
        {
          success: false,
          errorCode: "FORBIDDEN",
          message: "Permission denied: Guests may only view invoices for their own bookings.",
        },
        true
      );
    }

    const nights = Math.max(
      1,
      Math.round(
        (booking.checkOutDate.getTime() - booking.checkInDate.getTime()) /
          (1000 * 60 * 60 * 24)
      )
    );
    const ratePerNight = Number(booking.room.pricePerNight);
    const totalAmount = Number(booking.totalAmount);
    const balanceDue = booking.paymentStatus === PaymentStatus.PAID ? 0 : totalAmount;

    return buildToolResult({
      success: true,
      invoice: {
        invoiceNumber: `INV-${booking.bookingCode}`,
        bookingCode: booking.bookingCode,
        bookingStatus: booking.status,
        guestName: booking.guest.name,
        guestEmail: booking.guest.email,
        guestPhone: booking.guest.phone || null,
        roomNumber: booking.room.roomNumber,
        roomType: booking.room.type,
        checkInDate: booking.checkInDate.toISOString().split("T")[0],
        checkOutDate: booking.checkOutDate.toISOString().split("T")[0],
        nights,
        ratePerNight,
        totalAmount,
        paymentStatus: booking.paymentStatus,
        balanceDue,
        currency: "INR (₹)",
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (error: any) {
    return buildToolResult(
      {
        success: false,
        errorCode: "INVOICE_ERROR",
        message: error.message || "Failed to generate booking invoice",
      },
      true
    );
  }
}
