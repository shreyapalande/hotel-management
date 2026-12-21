import { z } from "zod";

// The same limits as the backend's LoginRequest and RegisterRequest. These are
// for quick feedback only: the backend checks everything again.

// Trim first, then check: z.email() alone would reject "ada@example.com ".
const email = z.string().trim().pipe(z.email("Enter a valid email address"));

const tooLong = (max: number) => `Use at most ${max} characters`;

export const loginSchema = z.object({
  email,
  // No minimum here: an old password may predate today's rules, and the
  // backend gives one answer for any wrong password anyway.
  password: z.string().min(1, "Enter your password").max(128, tooLong(128)),
});

export const registerSchema = z.object({
  full_name: z.string().trim().min(1, "Enter your name").max(200, tooLong(200)),
  email,
  // Not trimmed: spaces may be part of a password.
  password: z.string().min(8, "Use at least 8 characters").max(128, tooLong(128)),
});
