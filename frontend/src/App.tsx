import { Button } from "@/components/ui/button";
import { Package } from "lucide-react";

function App() {
    return (
        <main className="min-h-screen flex flex-col items-center justify-center gap-6">
            <Package className="size-12" />

            <h1 className="text-4xl font-bold">
                RentLoop
            </h1>

            <p className="text-muted-foreground">
                Frontend setup completed successfully.
            </p>

            <Button>Get Started</Button>
        </main>
    );
}

export default App;