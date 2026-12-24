import prisma from "../src/db/prisma.js";

async function main() {
    try {
        await prisma.$connect();

        console.log("Database connected successfully");

        const categories = await prisma.category.findMany();
        const colleges = await prisma.college.findMany();

        console.log("Categories:", categories.length);
        console.log("Colleges:", colleges.length);
    } finally {
        await prisma.$disconnect();
    }
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});