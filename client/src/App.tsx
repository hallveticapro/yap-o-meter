import { Switch, Route } from "wouter";
import NotFound from "@/pages/not-found";
import VoiceMeter from "@/pages/voice-meter";

export default function App() {
  return (
    <Switch>
      <Route path="/" component={VoiceMeter} />
      <Route component={NotFound} />
    </Switch>
  );
}
