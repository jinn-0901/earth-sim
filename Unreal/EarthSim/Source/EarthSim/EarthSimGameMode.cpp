#include "EarthSimGameMode.h"
#include "EarthSimCityActor.h"
#include "GameFramework/SpectatorPawn.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/Pawn.h"
#include "Engine/World.h"

AEarthSimGameMode::AEarthSimGameMode()
{
    DefaultPawnClass = ASpectatorPawn::StaticClass();
}

void AEarthSimGameMode::BeginPlay()
{
    Super::BeginPlay();
    if (UWorld* World = GetWorld())
    {
        FActorSpawnParameters Params;
        Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
        World->SpawnActor<AEarthSimCityActor>(AEarthSimCityActor::StaticClass(), FVector::ZeroVector, FRotator::ZeroRotator, Params);
        if (APlayerController* PC = World->GetFirstPlayerController())
        {
            if (APawn* Pawn = PC->GetPawn())
            {
                Pawn->SetActorLocation(FVector(0.0f, -62000.0f, 42000.0f));
                PC->SetControlRotation(FRotator(-27.0f, 90.0f, 0.0f));
            }
        }
    }
}