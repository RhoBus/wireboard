package demo.di

@Module
@InstallIn(SingletonComponent::class)
abstract class AppModule {
    @Binds abstract fun bindRepo(impl: UserRepositoryImpl): IUserRepository

    companion object {
        @Provides fun provideApi(): ApiUserDataSource = ApiUserDataSource()
    }
}
