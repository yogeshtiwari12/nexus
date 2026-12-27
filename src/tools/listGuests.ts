import { z } from "zod";
import { prisma } from "../db";
import { AuthContext, checkPermission } from "../auth";
import { BookingStatus, Role } from "@prisma/client";
import { buildToolResult, isNewRecord } from "./response";

export const listGuestsSchema = z.object({
  search: z.string().nullish().describe("Search name, email, or phone"),
  bookingStatus: z
    .enum(["CONFIRMED", "CHECKED_IN", "CHECKED_OUT", "CANCELLED"])
    .nullish()
    .describe("Filter by booking status"),
});

export type ListGuestsInput = z.infer<typeof listGuestsSchema>;

export async function handleListGuests(input: ListGuestsInput, auth: AuthContext) {
  try {
    const perm = checkPermission(auth, [Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF]);
    if (!perm.allowed) {
      return buildToolResult(
        {
          success: false,
          errorCode: "FORBIDDEN",
          message: `Permission denied: Role '${auth.role}' is not authorized to view all guest details. Required: STAFF, ADMIN, or SUPER_ADMIN.`,
        },
        true
      );
    }

    const where: Record<string, unknown> = {
      role: Role.GUEST,
    };

    if (input.search?.trim()) {
      const q = input.search.trim();
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
      ];
    }

    if (input.bookingStatus) {
      where.bookings = {
        some: { status: input.bookingStatus as BookingStatus },
      };
    }

    const guests = await prisma.user.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        address: true,
        city: true,
        country: true,
        idProofType: true,
        idProofNumber: true,
        vipTier: true,
        preferences: true,
        emergencyContact: true,
        createdAt: true,
        bookings: {
          orderBy: { checkInDate: "desc" },
          select: {
            bookingCode: true,
            checkInDate: true,
            checkOutDate: true,
            guestsCount: true,
            status: true,
            paymentStatus: true,
            totalAmount: true,
            room: { select: { roomNumber: true, type: true, floor: true } },
            _count: { select: { operations: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    const formatted = guests.map((g) => {
      const latest = g.bookings[0] || null;
      const totalPaidAmount = g.bookings
        .filter((b) => b.paymentStatus === "PAID")
        .reduce((sum, b) => sum + Number(b.totalAmount), 0);

      return {
        id: g.id,
        name: g.name,
        email: g.email,
        phone: g.phone || null,
        address: g.address || null,
        city: g.city || null,
        country: g.country || null,
        idProofType: g.idProofType || null,
        idProofNumber: g.idProofNumber || null,
        vipTier: g.vipTier || null,
        preferences: g.preferences || null,
        emergencyContact: g.emergencyContact || null,
        isNew: isNewRecord(g.createdAt, 5),
        totalBookings: g.bookings.length,
        totalPaidAmount,
        latestBooking: latest
          ? {
              bookingCode: latest.bookingCode,
              roomNumber: latest.room.roomNumber,
              roomType: latest.room.type,
              checkInDate: latest.checkInDate.toISOString().split("T")[0],
              checkOutDate: latest.checkOutDate.toISOString().split("T")[0],
              guestsCount: latest.guestsCount,
              status: latest.status,
              paymentStatus: latest.paymentStatus,
              totalAmount: Number(latest.totalAmount),
            }
          : null,
        bookings: g.bookings.map((b) => ({
          bookingCode: b.bookingCode,
          roomNumber: b.room.roomNumber,
          roomType: b.room.type,
          checkInDate: b.checkInDate.toISOString().split("T")[0],
          checkOutDate: b.checkOutDate.toISOString().split("T")[0],
          guestsCount: b.guestsCount,
          status: b.status,
          paymentStatus: b.paymentStatus,
          totalAmount: Number(b.totalAmount),
          requestsCount: b._count.operations,
        })),
        createdAt: g.createdAt.toISOString().split("T")[0],
      };
    });

    return buildToolResult({
      success: true,
      totalGuests: formatted.length,
      guests: formatted,
    });
  } catch (error: any) {
    return buildToolResult(
      {
        success: false,
        errorCode: "LIST_GUESTS_FAILED",
        message: error.message || "Failed to list guest details",
      },
      true
    );
  }
}
