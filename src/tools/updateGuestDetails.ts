import { z } from "zod";
import { prisma } from "../db";
import { AuthContext } from "../auth";
import { Department, Role, TaskPriority, TaskStatus } from "@prisma/client";
import { buildToolResult, cleanOptionalString, isValidEmail } from "./response";

export const updateGuestDetailsSchema = z.object({
  bookingCode: z.string().nullish().describe("Booking code"),
  guestEmail: z.string().nullish().describe("Guest email"),
  action: z
    .enum(["UPDATE_PROFILE", "SPECIAL_REQUEST", "UPDATE_GUEST_COUNT"])
    .default("UPDATE_PROFILE")
    .describe("UPDATE_PROFILE, SPECIAL_REQUEST, or UPDATE_GUEST_COUNT"),
  newName: z.string().nullish().describe("New name"),
  newPhone: z.string().nullish().describe("New phone"),
  newAddress: z.string().nullish().describe("Address"),
  newCity: z.string().nullish().describe("City"),
  newCountry: z.string().nullish().describe("Country"),
  idProofType: z
    .enum(["AADHAAR", "PASSPORT", "DRIVING_LICENSE", "PAN", "VOTER_ID"])
    .nullish()
    .describe("ID proof type"),
  idProofNumber: z.string().nullish().describe("ID proof number"),
  vipTier: z.enum(["STANDARD", "SILVER", "GOLD", "VIP"]).nullish().describe("VIP tier"),
  preferences: z.string().nullish().describe("Guest preferences"),
  emergencyContact: z.string().nullish().describe("Emergency contact"),
  guestsCount: z.number().int().min(1).max(10).nullish().describe("Guests count"),
  specialRequest: z.string().nullish().describe("Special request"),
  departmentForRequest: z
    .enum(["HOUSEKEEPING", "FRONT_DESK", "MAINTENANCE"])
    .nullish()
    .default("HOUSEKEEPING")
    .describe("Department for request"),
});

export type UpdateGuestDetailsInput = z.infer<typeof updateGuestDetailsSchema>;

export async function handleUpdateGuestDetails(
  input: UpdateGuestDetailsInput,
  auth: AuthContext
) {
  try {
    let targetBooking: any = null;
    let targetUser: any = null;

    if (input.bookingCode) {
      const normCode = input.bookingCode.trim().toUpperCase();
      targetBooking = await prisma.booking.findUnique({
        where: { bookingCode: normCode },
        include: {
          guest: true,
          room: true,
        },
      });
      if (targetBooking) {
        targetUser = targetBooking.guest;
      }
    }

    const cleanEmail = cleanOptionalString(input.guestEmail);
    if (!targetUser && cleanEmail) {
      if (!isValidEmail(cleanEmail)) {
        return buildToolResult(
          { success: false, errorCode: "VALIDATION_ERROR", message: "guestEmail must be a valid email." },
          true
        );
      }
      targetUser = await prisma.user.findUnique({
        where: { email: cleanEmail.toLowerCase() },
      });
    }

    if (!targetUser && !targetBooking) {
      return buildToolResult(
        {
          success: false,
          errorCode: "NOT_FOUND",
          message:
            "Please provide a valid bookingCode or guestEmail to update details.",
        },
        true
      );
    }

    // Fail closed: guests must be authenticated and may only modify their own booking/profile
    if (
      auth.role === Role.GUEST &&
      (!auth.email || !targetUser || targetUser.email !== auth.email)
    ) {
      return buildToolResult(
        {
          success: false,
          errorCode: "FORBIDDEN",
          message:
            "Guests are only authorized to update their own booking and contact details.",
        },
        true
      );
    }

    const updatesApplied: string[] = [];

    const userUpdate: Record<string, unknown> = {};
    const cName = cleanOptionalString(input.newName);
    const cPhone = cleanOptionalString(input.newPhone);
    const cAddr = cleanOptionalString(input.newAddress);
    const cCity = cleanOptionalString(input.newCity);
    const cCountry = cleanOptionalString(input.newCountry);
    const cIdNum = cleanOptionalString(input.idProofNumber);
    const cPref = cleanOptionalString(input.preferences);
    const cEmergency = cleanOptionalString(input.emergencyContact);

    if (cName) {
      userUpdate.name = cName;
      updatesApplied.push(`Name updated to '${cName}'`);
    }
    if (cPhone) {
      userUpdate.phone = cPhone;
      updatesApplied.push(`Phone updated to '${cPhone}'`);
    }
    if (cAddr) {
      userUpdate.address = cAddr;
      updatesApplied.push("Address updated");
    }
    if (cCity) {
      userUpdate.city = cCity;
      updatesApplied.push(`City set to '${cCity}'`);
    }
    if (cCountry) {
      userUpdate.country = cCountry;
      updatesApplied.push(`Country set to '${cCountry}'`);
    }
    if (input.idProofType) {
      userUpdate.idProofType = input.idProofType;
      updatesApplied.push(`ID proof type set to '${input.idProofType}'`);
    }
    if (cIdNum) {
      userUpdate.idProofNumber = cIdNum;
      updatesApplied.push("ID proof number updated");
    }
    if (input.vipTier) {
      userUpdate.vipTier = input.vipTier;
      updatesApplied.push(`VIP tier set to '${input.vipTier}'`);
    }
    if (cPref) {
      userUpdate.preferences = cPref;
      updatesApplied.push("Preferences updated");
    }
    if (cEmergency) {
      userUpdate.emergencyContact = cEmergency;
      updatesApplied.push("Emergency contact updated");
    }

    if (targetUser && Object.keys(userUpdate).length > 0) {
      targetUser = await prisma.user.update({
        where: { id: targetUser.id },
        data: userUpdate,
      });
    }

    if (targetBooking && typeof input.guestsCount === "number") {
      targetBooking = await prisma.booking.update({
        where: { id: targetBooking.id },
        data: { guestsCount: input.guestsCount },
        include: { guest: true, room: true },
      });
      updatesApplied.push(`Guest count set to ${input.guestsCount}`);
    }

    let createdTask: any = null;
    const cleanSpecial = cleanOptionalString(input.specialRequest);
    if (cleanSpecial && targetBooking) {
      const todayNormalized = new Date(new Date().toISOString().split("T")[0]);
      createdTask = await prisma.operationTask.create({
        data: {
          date: todayNormalized,
          roomId: targetBooking.roomId,
          bookingId: targetBooking.id,
          department: input.departmentForRequest as Department,
          todayTask: `[Guest Request] ${cleanSpecial}`,
          status: TaskStatus.PENDING,
          priority: TaskPriority.HIGH,
          issueBlocker: "Guest in room",
          nextAction: "Execute guest preference & confirm with Front Desk",
        },
      });
      await prisma.booking.update({
        where: { id: targetBooking.id },
        data: { specialRequests: cleanSpecial },
      });
      updatesApplied.push(
        `Staff Task created for ${input.departmentForRequest}: "${cleanSpecial}"`
      );
    }

    return buildToolResult({
      success: true,
      message: `Guest details successfully updated: ${updatesApplied.join(", ") || "No changes requested"}.`,
      bookingCode: targetBooking?.bookingCode || null,
      guestName: targetUser?.name || null,
      guestEmail: targetUser?.email || null,
      guestPhone: targetUser?.phone || null,
      address: targetUser?.address || null,
      city: targetUser?.city || null,
      country: targetUser?.country || null,
      idProofType: targetUser?.idProofType || null,
      idProofNumber: targetUser?.idProofNumber || null,
      vipTier: targetUser?.vipTier || "STANDARD",
      preferences: targetUser?.preferences || null,
      emergencyContact: targetUser?.emergencyContact || null,
      roomNumber: targetBooking?.room?.roomNumber || null,
      guestsCount: targetBooking?.guestsCount || null,
      specialRequestLogged: cleanSpecial || null,
      createdStaffTaskId: createdTask?.id || null,
      updatedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    return buildToolResult(
      {
        success: false,
        errorCode: "GUEST_UPDATE_FAILED",
        message: error.message || "Failed to update guest details",
      },
      true
    );
  }
}
