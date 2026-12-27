import { z } from "zod";
import { prisma } from "../db";
import { AuthContext, checkPermission, hashPassword, invalidateAuthCache } from "../auth";
import { Department, Role } from "@prisma/client";
import { buildToolResult, cleanOptionalString, isNewRecord, isValidEmail } from "./response";

export const manageUserSchema = z.object({
  action: z
    .enum(["LIST_USERS", "CREATE_USER", "UPDATE_USER", "DELETE_USER"])
    .describe("LIST_USERS, CREATE_USER, UPDATE_USER, or DELETE_USER"),
  targetEmail: z.string().nullish().describe("Target user email"),
  targetPhone: z.string().nullish().describe("Target phone for DELETE_USER"),
  newName: z.string().nullish().describe("Full name"),
  newRole: z.enum(["SUPER_ADMIN", "ADMIN", "STAFF", "GUEST"]).nullish().describe("User role"),
  newDepartment: z
    .enum(["FRONT_DESK", "HOUSEKEEPING", "MAINTENANCE", "MANAGEMENT"])
    .nullish()
    .describe("Department"),
  newPhone: z.string().nullish().describe("Phone number"),
  newPassword: z.string().nullish().describe("Password (min 6 chars)"),
});

export type ManageUserInput = z.infer<typeof manageUserSchema>;

export async function handleManageUser(input: ManageUserInput, auth: AuthContext) {
  try {
    const allowedRoles =
      input.action === "LIST_USERS"
        ? [Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF]
        : [Role.SUPER_ADMIN];

    const perm = checkPermission(auth, allowedRoles);
    if (!perm.allowed) {
      return buildToolResult(
        {
          success: false,
          errorCode: "FORBIDDEN",
          message: `Permission denied: Role ${auth.role} is not authorized to ${
            input.action === "LIST_USERS"
              ? "view guest and user lists"
              : input.action === "DELETE_USER"
                ? "delete users"
                : "create or modify users"
          }.`,
        },
        true
      );
    }

    if (input.action === "LIST_USERS") {
      const users = await prisma.user.findMany({
        orderBy: [{ createdAt: "desc" }, { role: "asc" }],
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          department: true,
          phone: true,
          createdAt: true,
        },
      });

      return buildToolResult({
        success: true,
        totalUsers: users.length,
        users: users.map((u) => ({
          ...u,
          createdAt: u.createdAt.toISOString(),
          isNew: isNewRecord(u.createdAt, 5),
        })),
      });
    }

    if (input.action === "CREATE_USER") {
      const targetEmail = cleanOptionalString(input.targetEmail);
      const newName = cleanOptionalString(input.newName);
      const newPassword = cleanOptionalString(input.newPassword);
      if (!targetEmail || !newName || !isValidEmail(targetEmail)) {
        return buildToolResult(
          {
            success: false,
            errorCode: "VALIDATION_ERROR",
            message: "CREATE_USER requires valid targetEmail and newName.",
          },
          true
        );
      }

      const existing = await prisma.user.findUnique({
        where: { email: targetEmail.toLowerCase() },
      });

      if (existing) {
        return buildToolResult(
          {
            success: false,
            errorCode: "USER_EXISTS",
            message: `User with email '${input.targetEmail}' already exists.`,
          },
          true
        );
      }

      if (newPassword && newPassword.length < 6) {
        return buildToolResult(
          { success: false, errorCode: "VALIDATION_ERROR", message: "newPassword must be at least 6 characters." },
          true
        );
      }

      const created = await prisma.user.create({
        data: {
          email: targetEmail.toLowerCase(),
          name: newName,
          passwordHash: newPassword ? hashPassword(newPassword) : null,
          role: (input.newRole as Role) || Role.STAFF,
          department: input.newDepartment ? (input.newDepartment as Department) : null,
          phone: cleanOptionalString(input.newPhone) || null,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          department: true,
          phone: true,
          createdAt: true,
        },
      });

      return buildToolResult({
        success: true,
        message: `User '${created.email}' created with role ${created.role}.`,
        user: {
          ...created,
          createdAt: created.createdAt.toISOString(),
          isNew: isNewRecord(created.createdAt, 5),
        },
      });
    }

    if (input.action === "UPDATE_USER") {
      const targetEmail = cleanOptionalString(input.targetEmail)?.toLowerCase();
      if (!targetEmail || !isValidEmail(targetEmail)) {
        return buildToolResult(
          {
            success: false,
            errorCode: "VALIDATION_ERROR",
            message: "Valid targetEmail is required to update a user.",
          },
          true
        );
      }

      const existing = await prisma.user.findUnique({
        where: { email: targetEmail },
      });

      if (!existing) {
        return buildToolResult(
          {
            success: false,
            errorCode: "USER_NOT_FOUND",
            message: `User with email '${targetEmail}' does not exist.`,
          },
          true
        );
      }

      const cleanNewName = cleanOptionalString(input.newName);
      const cleanNewPhone = cleanOptionalString(input.newPhone);
      const cleanNewPassword = cleanOptionalString(input.newPassword);
      if (cleanNewPassword && cleanNewPassword.length < 6) {
        return buildToolResult(
          { success: false, errorCode: "VALIDATION_ERROR", message: "newPassword must be at least 6 characters." },
          true
        );
      }

      const updateData: Record<string, unknown> = {};
      if (cleanNewName) updateData.name = cleanNewName;
      if (input.newRole) updateData.role = input.newRole as Role;
      if (input.newDepartment) updateData.department = input.newDepartment as Department;
      if (cleanNewPhone) updateData.phone = cleanNewPhone;
      if (cleanNewPassword) updateData.passwordHash = hashPassword(cleanNewPassword);

      const updated = await prisma.user.update({
        where: { email: targetEmail },
        data: updateData,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          department: true,
          phone: true,
          createdAt: true,
          updatedAt: true,
          bookings: {
            select: { bookingCode: true, status: true },
            orderBy: { createdAt: "desc" },
            take: 10,
          },
        },
      });

      const bookingCodes = updated.bookings.map((b) => b.bookingCode);
      invalidateAuthCache(updated.id);

      return buildToolResult({
        success: true,
        message: `User '${input.targetEmail}' successfully updated by SuperAdmin.`,
        user: {
          id: updated.id,
          name: updated.name,
          email: updated.email,
          role: updated.role,
          department: updated.department,
          phone: updated.phone,
          createdAt: updated.createdAt.toISOString(),
          isNew: isNewRecord(updated.createdAt, 5),
          updatedAt: updated.updatedAt.toISOString(),
          bookingCodes,
        },
      });
    }

    if (input.action === "DELETE_USER") {
      const targetEmail = cleanOptionalString(input.targetEmail)?.toLowerCase();
      const targetPhone = cleanOptionalString(input.targetPhone) || cleanOptionalString(input.newPhone);

      if (!targetEmail && !targetPhone) {
        return buildToolResult(
          {
            success: false,
            errorCode: "VALIDATION_ERROR",
            message: "Provide targetEmail or targetPhone to delete a user.",
          },
          true
        );
      }

      if (targetEmail && !isValidEmail(targetEmail)) {
        return buildToolResult(
          { success: false, errorCode: "VALIDATION_ERROR", message: "targetEmail must be a valid email address." },
          true
        );
      }

      let targetUser: {
        id: string;
        name: string;
        email: string;
        phone: string | null;
        role: Role;
      } | null = null;

      if (targetEmail) {
        targetUser = await prisma.user.findUnique({
          where: { email: targetEmail },
          select: { id: true, name: true, email: true, phone: true, role: true },
        });
      } else if (targetPhone) {
        const normalizedDigits = targetPhone.replace(/\D/g, "");
        const candidates = await prisma.user.findMany({
          where: {
            OR: [
              { phone: targetPhone },
              ...(normalizedDigits.length >= 6 ? [{ phone: { contains: normalizedDigits.slice(-10) } }] : []),
            ],
          },
          select: { id: true, name: true, email: true, phone: true, role: true },
        });

        if (candidates.length > 1) {
          return buildToolResult(
            {
              success: false,
              errorCode: "AMBIGUOUS_PHONE",
              message: `Multiple users matched phone '${targetPhone}' (${candidates.map((c) => c.email).join(", ")}). Provide targetEmail to delete safely.`,
            },
            true
          );
        }
        targetUser = candidates[0] || null;
      }

      if (!targetUser) {
        return buildToolResult(
          {
            success: false,
            errorCode: "USER_NOT_FOUND",
            message: `No user found matching ${targetEmail ? `email '${targetEmail}'` : `phone '${targetPhone}'`}.`,
          },
          true
        );
      }

      if ((auth.userId && targetUser.id === auth.userId) || (auth.email && targetUser.email === auth.email.toLowerCase())) {
        return buildToolResult(
          {
            success: false,
            errorCode: "FORBIDDEN",
            message: "Cannot delete your own currently signed-in account.",
          },
          true
        );
      }

      await prisma.user.delete({ where: { id: targetUser.id } });
      invalidateAuthCache(targetUser.id);

      return buildToolResult({
        success: true,
        deleted: true,
        message: `User '${targetUser.name}' (${targetUser.email}${targetUser.phone ? ` · ${targetUser.phone}` : ""}) deleted successfully.`,
        deletedUser: {
          id: targetUser.id,
          name: targetUser.name,
          email: targetUser.email,
          phone: targetUser.phone || null,
          role: targetUser.role,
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
        errorCode: "USER_MODIFICATION_FAILED",
        message: error.message || "Failed to manage user",
      },
      true
    );
  }
}
