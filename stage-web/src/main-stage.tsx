import { createRoot } from "react-dom/client";
import { LiveStage } from "@/stage/LiveStage";
import "@/stage/stage.css";

const rootElement = document.getElementById("root");

if (rootElement === null) {
  throw new Error("缺少舞台根节点 #root");
}

createRoot(rootElement).render(<LiveStage />);
