import '../../styles/ERAdmin.css';
import AdminShell from "./_components/AdminShell";

export const metadata = {
  title: 'Admin',
};

export default function AdminLayout({ children }) {
  return <AdminShell>{children}</AdminShell>;
}
