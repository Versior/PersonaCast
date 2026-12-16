import { createRoot } from "react-dom/client";
import { ConsoleApp } from "@/console/ConsoleApp";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import "@/console/console.css";

const rootElement = document.getElementById("root");

if (rootElement === null) {
  throw new Error("缺少控制台根节点 #root");
}

createRoot(rootElement).render(
  <ErrorBoundary>
    <ConsoleApp />
  </ErrorBoundary>,
);
