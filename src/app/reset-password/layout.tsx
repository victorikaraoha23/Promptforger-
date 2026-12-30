import { connection } from "next/server";

export default async function ResetPasswordLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await connection();
  return children;
}
