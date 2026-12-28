import AdminPanel from "../../components/AdminPanel";

export function meta() {
  return [{ title: "Admin Panel — Roomify" }];
}

export default function AdminRoute() {
  return <AdminPanel />;
}
