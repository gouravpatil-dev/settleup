import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "./context/AuthProvider";
import { ToastProvider } from "./context/ToastProvider";
import { ConfirmProvider } from "./context/ConfirmProvider";
import { RealtimeProvider } from "./context/RealtimeProvider";
import { AppLayout } from "./components/AppLayout";
import { RequireAuth } from "./components/RequireAuth";
import { Login } from "./pages/Login";
import { Register } from "./pages/Register";
import { ForgotPassword } from "./pages/ForgotPassword";
import { ResetPassword } from "./pages/ResetPassword";
import { JoinGroup } from "./pages/JoinGroup";
import { Dashboard } from "./pages/Dashboard";
import { Groups } from "./pages/Groups";
import { GroupDetails } from "./pages/GroupDetails";
import { Expenses } from "./pages/Expenses";
import { Activity } from "./pages/Activity";
import { AddExpense } from "./pages/AddExpense";
import { EditExpense } from "./pages/EditExpense";
import { ExpenseDetails } from "./pages/ExpenseDetails";
import { Balances } from "./pages/Balances";
import { Analytics } from "./pages/Analytics";
import { Recurring } from "./pages/Recurring";
import { AlgorithmVisualizer } from "./pages/AlgorithmVisualizer";
import { NotFound } from "./pages/NotFound";

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <RealtimeProvider>
            <ConfirmProvider>
              <Routes>
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Register />} />
                <Route path="/forgot-password" element={<ForgotPassword />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                {/* Public: shows what the group is before asking for an account. */}
                <Route path="/join/:token" element={<JoinGroup />} />

                <Route element={<AppLayout />}>
                  {/* Public: a shareable demo of the algorithm, no account needed. */}
                  <Route path="/algorithm" element={<AlgorithmVisualizer />} />
                  <Route element={<RequireAuth />}>
                    <Route path="/" element={<Dashboard />} />
                    <Route path="/groups" element={<Groups />} />
                    <Route path="/groups/:groupId" element={<GroupDetails />} />
                    <Route path="/groups/:groupId/expenses" element={<Expenses />} />
                    <Route path="/groups/:groupId/activity" element={<Activity />} />
                    <Route path="/groups/:groupId/expenses/new" element={<AddExpense />} />
                    <Route path="/groups/:groupId/expenses/:expenseId" element={<ExpenseDetails />} />
                    <Route path="/groups/:groupId/expenses/:expenseId/edit" element={<EditExpense />} />
                    <Route path="/groups/:groupId/balances" element={<Balances />} />
                    <Route path="/groups/:groupId/analytics" element={<Analytics />} />
                    <Route path="/groups/:groupId/recurring" element={<Recurring />} />
                  </Route>
                  <Route path="*" element={<NotFound />} />
                </Route>
              </Routes>
            </ConfirmProvider>
          </RealtimeProvider>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
