import { z } from "zod";
import { prisma } from "../db";
import { AuthContext, checkPermission } from "../auth";
import { PaymentStatus, Role } from "@prisma/client";
import { buildToolResult } from "./response";

export const managePaymentSchema = z.object({
  action: z
    .enum(["UPDATE_PAYMENT_STATUS", "RECORD_PAYMENT", "REFUND", "GET_PAYMENT_INFO"])
    .describe("UPDATE_PAYMENT_STATUS, RECORD_PAYMENT, REFUND, or GET_PAYMENT_INFO"),
  bookingCode: z.string().min(1, "bookingCode is required").describe("Booking code e.g. B001"),
  newPaymentStatus: z.enum(["PAID", "PENDING", "REFUNDED"]).nullish().describe("Payment status"),
  paidAmount: z.number().nullish().describe("Amount INR"),
  paymentMethod: z.string().nullish().describe("UPI, CASH, CARD"),
  transactionNote: z.string().nullish().describe("Reference note"),
});

export type ManagePaymentInput = z.infer<typeof managePaymentSchema>;

export async function handleManagePayment(input: ManagePaymentInput, auth: AuthContext) {
  try {
    const perm = checkPermission(auth, [Role.ADMIN, Role.SUPER_ADMIN]);
    if (!perm.allowed) {
      return buildToolResult(
        {
          success: false,
          errorCode: "FORBIDDEN",
          message: `Permission denied: Role '${auth.role}' is not authorized to modify financial payment records. Only ADMIN and SUPER_ADMIN have access.`,
        },
        true
      );
    }

    if (!input.bookingCode) {
      return buildToolResult(
        {
          success: false,
          errorCode: "VALIDATION_ERROR",
          message: "bookingCode is required to manage payment.",
        },
        true
      );
    }

    const normCode = input.bookingCode.trim().toUpperCase();

    const booking = await prisma.booking.findUnique({
      where: { bookingCode: normCode },
      include: {
        guest: { select: { id: true, name: true, email: true, phone: true } },
        room: { select: { roomNumber: true, type: true, pricePerNight: true } },
      },
    });

    if (!booking) {
      return buildToolResult(
        {
          success: false,
          errorCode: "BOOKING_NOT_FOUND",
          message: `Booking with code '${normCode}' not found.`,
        },
        true
      );
    }

    if (input.action === "GET_PAYMENT_INFO") {
      return buildToolResult({
        success: true,
        bookingCode: booking.bookingCode,
        guestName: booking.guest.name,
        guestEmail: booking.guest.email,
        roomNumber: booking.room.roomNumber,
        paymentStatus: booking.paymentStatus,
        totalAmount: Number(booking.totalAmount),
        currency: "INR (₹)",
        isFullyPaid: booking.paymentStatus === PaymentStatus.PAID,
      });
    }

    const totalDue = Number(booking.totalAmount);
    let nextPaymentStatus: PaymentStatus;

    if (input.action === "REFUND") {
      nextPaymentStatus = PaymentStatus.REFUNDED;
    } else if (input.action === "RECORD_PAYMENT") {
      if (typeof input.paidAmount === "number" && input.paidAmount > 0) {
        nextPaymentStatus =
          input.paidAmount >= totalDue ? PaymentStatus.PAID : PaymentStatus.PENDING;
      } else {
        nextPaymentStatus = PaymentStatus.PAID;
      }
    } else if (input.newPaymentStatus) {
      nextPaymentStatus = input.newPaymentStatus as PaymentStatus;
    } else {
      nextPaymentStatus = PaymentStatus.PAID;
    }

    const updatedBooking = await prisma.booking.update({
      where: { bookingCode: normCode },
      data: { paymentStatus: nextPaymentStatus },
      include: {
        guest: { select: { name: true, email: true, phone: true } },
        room: { select: { roomNumber: true, type: true } },
      },
    });

    const statusNote =
      nextPaymentStatus === PaymentStatus.PAID
        ? "Payment marked as fully PAID"
        : nextPaymentStatus === PaymentStatus.REFUNDED
          ? "Payment status updated to REFUNDED"
          : "Payment marked as PENDING";

    const methodNote = input.paymentMethod ? ` via ${input.paymentMethod}` : "";
    const txnNote = input.transactionNote ? ` (Ref: ${input.transactionNote})` : "";

    return buildToolResult({
      success: true,
      message: `${statusNote} for booking ${booking.bookingCode} (Guest: ${booking.guest.name})${methodNote}${txnNote}.`,
      bookingCode: updatedBooking.bookingCode,
      guestName: updatedBooking.guest.name,
      roomNumber: updatedBooking.room.roomNumber,
      newPaymentStatus: updatedBooking.paymentStatus,
      totalAmount: Number(updatedBooking.totalAmount),
      paymentMethod: input.paymentMethod || null,
      transactionNote: input.transactionNote || null,
      updatedBy: auth.email || null,
      updatedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    return buildToolResult(
      {
        success: false,
        errorCode: "PAYMENT_UPDATE_FAILED",
        message: error.message || "Failed to update payment status",
      },
      true
    );
  }
}
