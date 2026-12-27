import { z } from "zod";
import { prisma } from "../db";
import { AuthContext, checkPermission } from "../auth";
import { BookingStatus, Role, RoomStatus, RoomType } from "@prisma/client";
import { buildToolResult, cleanOptionalString, isNewRecord, isValidIsoDate } from "./response";

export const manageRoomSchema = z.object({
  action: z
    .enum(["LIST_ROOMS", "CHECK_AVAILABILITY", "CREATE_ROOM", "UPDATE_ROOM"])
    .describe("LIST_ROOMS, CHECK_AVAILABILITY, CREATE_ROOM, UPDATE_ROOM"),
  roomNumber: z.string().nullish().describe("Room number e.g. 104"),
  type: z.enum(["STANDARD", "DELUXE", "SUITE"]).nullish().describe("Room type"),
  status: z.enum(["AVAILABLE", "OCCUPIED", "CLEANING", "MAINTENANCE"]).nullish().describe("Room status"),
  floor: z.number().int().positive().nullish().describe("Floor"),
  pricePerNight: z.number().positive().nullish().describe("Nightly rate INR"),
  checkInDate: z.string().nullish().describe("YYYY-MM-DD"),
  checkOutDate: z.string().nullish().describe("YYYY-MM-DD"),
});

export type ManageRoomInput = z.infer<typeof manageRoomSchema>;

export async function handleManageRoom(input: ManageRoomInput, auth: AuthContext) {
  try {
    if (input.action === "LIST_ROOMS") {
      const where: Record<string, unknown> = {};
      if (input.status) where.status = input.status as RoomStatus;
      if (input.type) where.type = input.type as RoomType;
      if (input.floor !== undefined) where.floor = input.floor;

      const rooms = await prisma.room.findMany({
        where,
        orderBy: { roomNumber: "asc" },
      });

      return buildToolResult({
        success: true,
        totalRooms: rooms.length,
        rooms: rooms.map((r) => ({
          id: r.id,
          roomNumber: r.roomNumber,
          type: r.type,
          status: r.status,
          floor: r.floor,
          pricePerNight: Number(r.pricePerNight),
          createdAt: r.createdAt.toISOString(),
          isNew: isNewRecord(r.createdAt, 5),
        })),
      });
    }

    if (input.action === "CHECK_AVAILABILITY") {
      const checkInDate = cleanOptionalString(input.checkInDate);
      const checkOutDate = cleanOptionalString(input.checkOutDate);
      if (!checkInDate || !checkOutDate || !isValidIsoDate(checkInDate) || !isValidIsoDate(checkOutDate)) {
        return buildToolResult(
          {
            success: false,
            errorCode: "VALIDATION_ERROR",
            message: "CHECK_AVAILABILITY requires checkInDate and checkOutDate (YYYY-MM-DD).",
          },
          true
        );
      }

      const inDate = new Date(checkInDate);
      const outDate = new Date(checkOutDate);
      if (outDate <= inDate) {
        return buildToolResult(
          {
            success: false,
            errorCode: "INVALID_DATES",
            message: "checkOutDate must be strictly after checkInDate.",
          },
          true
        );
      }

      const nights = Math.max(
        1,
        Math.round((outDate.getTime() - inDate.getTime()) / (1000 * 60 * 60 * 24))
      );

      const where: Record<string, unknown> = {
        status: { not: RoomStatus.MAINTENANCE },
      };
      if (input.type) where.type = input.type as RoomType;

      const rooms = await prisma.room.findMany({
        where,
        include: {
          bookings: {
            where: {
              status: { in: [BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN] },
              AND: [
                { checkInDate: { lt: outDate } },
                { checkOutDate: { gt: inDate } },
              ],
            },
            select: { bookingCode: true },
          },
        },
        orderBy: { roomNumber: "asc" },
      });

      const availableRooms = rooms
        .filter((r) => r.bookings.length === 0)
        .map((r) => ({
          roomNumber: r.roomNumber,
          type: r.type,
          status: r.status,
          floor: r.floor,
          pricePerNight: Number(r.pricePerNight),
          estimatedTotal: `₹${Number(r.pricePerNight) * nights}`,
          nights,
          createdAt: r.createdAt.toISOString(),
          isNew: isNewRecord(r.createdAt, 5),
        }));

      return buildToolResult({
        success: true,
        checkInDate,
        checkOutDate,
        nights,
        totalAvailable: availableRooms.length,
        rooms: availableRooms,
      });
    }

    if (input.action === "CREATE_ROOM") {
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

      if (!input.roomNumber || !input.pricePerNight) {
        return buildToolResult(
          {
            success: false,
            errorCode: "VALIDATION_ERROR",
            message: "CREATE_ROOM requires roomNumber and pricePerNight.",
          },
          true
        );
      }

      const normRoom = input.roomNumber.trim();
      const existing = await prisma.room.findUnique({
        where: { roomNumber: normRoom },
      });

      if (existing) {
        return buildToolResult(
          {
            success: false,
            errorCode: "ROOM_EXISTS",
            message: `Room '${normRoom}' already exists in inventory.`,
          },
          true
        );
      }

      const created = await prisma.room.create({
        data: {
          roomNumber: normRoom,
          type: (input.type as RoomType) || RoomType.STANDARD,
          status: (input.status as RoomStatus) || RoomStatus.AVAILABLE,
          pricePerNight: input.pricePerNight,
          floor: input.floor || 1,
        },
      });

      return buildToolResult({
        success: true,
        message: `Room ${created.roomNumber} (${created.type}) added to inventory.`,
        room: {
          id: created.id,
          roomNumber: created.roomNumber,
          type: created.type,
          status: created.status,
          floor: created.floor,
          pricePerNight: Number(created.pricePerNight),
          createdAt: created.createdAt.toISOString(),
          isNew: isNewRecord(created.createdAt, 5),
        },
      });
    }

    if (input.action === "UPDATE_ROOM") {
      // STAFF may update cleaning/maintenance status; only ADMIN/SUPER_ADMIN may change price/type/floor
      const isPriceOrSpecEdit =
        input.pricePerNight !== undefined || input.type !== undefined || input.floor !== undefined;
      const perm = checkPermission(
        auth,
        isPriceOrSpecEdit ? [Role.ADMIN, Role.SUPER_ADMIN] : [Role.STAFF, Role.ADMIN, Role.SUPER_ADMIN]
      );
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

      if (!input.roomNumber) {
        return buildToolResult(
          {
            success: false,
            errorCode: "VALIDATION_ERROR",
            message: "UPDATE_ROOM requires roomNumber.",
          },
          true
        );
      }

      const normRoom = input.roomNumber.trim();
      const existing = await prisma.room.findUnique({ where: { roomNumber: normRoom } });
      if (!existing) {
        return buildToolResult(
          {
            success: false,
            errorCode: "ROOM_NOT_FOUND",
            message: `Room '${normRoom}' does not exist.`,
          },
          true
        );
      }

      const updateData: Record<string, unknown> = {};
      if (input.status) updateData.status = input.status as RoomStatus;
      if (input.type) updateData.type = input.type as RoomType;
      if (input.pricePerNight !== undefined) updateData.pricePerNight = input.pricePerNight;
      if (input.floor !== undefined) updateData.floor = input.floor;

      if (Object.keys(updateData).length === 0) {
        return buildToolResult(
          {
            success: false,
            errorCode: "VALIDATION_ERROR",
            message: "Provide at least one field to update (status, type, pricePerNight, or floor).",
          },
          true
        );
      }

      const updated = await prisma.room.update({
        where: { roomNumber: normRoom },
        data: updateData,
      });

      return buildToolResult({
        success: true,
        message: `Room ${updated.roomNumber} updated (${updated.status}, ₹${Number(updated.pricePerNight)}/night).`,
        room: {
          id: updated.id,
          roomNumber: updated.roomNumber,
          type: updated.type,
          status: updated.status,
          floor: updated.floor,
          pricePerNight: Number(updated.pricePerNight),
          createdAt: updated.createdAt.toISOString(),
          isNew: isNewRecord(updated.createdAt, 5),
        },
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
        errorCode: "ROOM_OPERATION_FAILED",
        message: error.message || "Failed to manage rooms",
      },
      true
    );
  }
}
