package demo.domain

data class User(val id: String, val name: String, val email: String)

enum class Role { ADMIN, MEMBER }

data class UserDto(val id: String, val role: Role)
