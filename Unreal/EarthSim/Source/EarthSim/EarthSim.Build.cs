using UnrealBuildTool;

public class EarthSim : ModuleRules
{
    public EarthSim(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new string[]
        {
            "Core", "CoreUObject", "Engine", "InputCore",
            "HTTP", "Json", "JsonUtilities", "ProceduralMeshComponent"
        });
    }
}