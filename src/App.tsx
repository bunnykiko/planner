import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import ProtectedRoute from './features/auth/ProtectedRoute'
import LoginPage from './features/auth/LoginPage'
import RegisterPage from './features/auth/RegisterPage'
import Layout from './components/Layout'
import HomePage from './pages/HomePage'
import WalletsPage from './features/wallets/WalletsPage'
import TransactionsPage from './features/transactions/TransactionsPage'
import SpacePage from './features/spaces/SpacePage'
import GoalsPage from './features/goals/GoalsPage'
import TasksPage from './features/tasks/TasksPage'
import CalendarPage from './features/calendar/CalendarPage'
import DebtsPage from './features/debts/DebtsPage'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />

        <Route element={<ProtectedRoute />}>
          <Route element={<Layout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/wallets" element={<WalletsPage />} />
            <Route path="/transactions" element={<TransactionsPage />} />
            <Route path="/debts" element={<DebtsPage />} />
            <Route path="/goals" element={<GoalsPage />} />
            <Route path="/space" element={<SpacePage />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}